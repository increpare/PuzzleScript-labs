#include "controls_input.hpp"
#include "controls_mailbox.hpp"
#include "board_pins.hpp"
#include "driver/i2c_master.h"
#include "mcp23017.hpp"

#include <array>
#include <initializer_list>

using Action = ps_probe::PlayerAction;
using Input = pocket_card::ControlsInput;

static void exercise(int pin, Action action);
#include "pins.hpp"

static int64_t time_ms = 0;
static pocket_card::Mcp23017GpioSnapshot sample;
static bool bus_error = false;
static int amp_n = 1;

int64_t esp_timer_get_time() { return time_ms * 1000; }
int gpio_set_level(int pin, int level) {
    assert(pin == GPIO_NUM_1);
    amp_n = level;
    return ESP_OK;
}

// Exercise the real expander driver. Start with a retained BANK=1 and
// inverted input polarity to simulate an ESP reset without U1 losing power.
static bool bank_one = true;
static std::array<uint8_t, 0x16> regs{};
static int probes = 0;
static int fail_write = -1;
static bool fail_mode_read = false;

esp_err_t i2c_new_master_bus(const i2c_master_bus_config_t* config, void** bus) {
    assert(config->sda_io_num == 16 && config->scl_io_num == 15);
    assert(config->flags.enable_internal_pullup);
    *bus = &regs;
    return ESP_OK;
}

esp_err_t i2c_master_probe(void*, uint8_t address, int) {
    ++probes;
    return address == 0x18 || address == 0x20 || address == 0x38 ? ESP_OK : ESP_ERR_NOT_FOUND;
}

esp_err_t i2c_master_bus_add_device(void*, const i2c_device_config_t* config, void** device) {
    assert(config->device_address == 0x20 && config->dev_addr_length == I2C_ADDR_BIT_LEN_7);
    assert(config->scl_speed_hz == 400000);
    *device = &regs;
    return ESP_OK;
}

esp_err_t i2c_master_bus_rm_device(void*) { return ESP_OK; }

esp_err_t i2c_master_transmit(void*, const uint8_t* tx, size_t count, int) {
    assert(count == 2 && tx[0] < regs.size());
    if (tx[0] == fail_write) return -1;
    if (bank_one) {
        assert(tx[0] == 0x05 && tx[1] == 0);
        bank_one = false;
        regs[0x0A] = 0;
    } else {
        regs[tx[0]] = tx[1];
    }
    return ESP_OK;
}

esp_err_t i2c_master_transmit_receive(
    void*, const uint8_t* tx, size_t tx_count, uint8_t* rx, size_t rx_count, int) {
    assert(!bank_one && tx_count == 1);
    if (*tx == 0x0A) {
        assert(rx_count == 1);
        if (fail_mode_read) return -1;
        rx[0] = regs[0x0A];
        return ESP_OK;
    }
    assert(*tx == 0x12 && rx_count == 2);
    assert(regs[0x0A] == 0x44);  // MIRROR, ODR, sequential reads.
    assert(regs[0] == 0x7F && regs[1] == 0x7F);
    assert(regs[2] == 0 && regs[3] == 0);
    assert(regs[4] == 0x7F && regs[5] == 0x03);
    assert(regs[8] == 0 && regs[9] == 0);
    assert(regs[0x0C] == 0 && regs[0x0D] == 0x7C);
    rx[0] = sample.gpio_a;
    if (bus_error) return -1;  // A was received, B was lost.
    rx[1] = sample.gpio_b;
    return ESP_OK;
}

static void close_switch(int pin) {
    if (pin <= 7) sample.gpio_b &= ~(1U << (pin - 1));
    else sample.gpio_a &= ~(1U << (pin - 21));
}

static void exercise(int pin, Action action) {
    for (bool muted : {false, true}) {
        pocket_card::ControlsInput input;
        sample = {};
        amp_n = 1;
        if (muted) close_switch(mutePin);
        assert(input.init() == ESP_OK);
        assert(amp_n == 1);
        for (int i = 0; i < 3; ++i) {
            time_ms += 5;
            input.poll();
        }
        assert(input.muted() == muted && amp_n == muted);
        assert(input.drain_events().empty());
        close_switch(pin);
        for (int i = 0; i < 3; ++i) {
            time_ms += 5;
            input.poll();
        }
        if (action == Action::Restart) {
            for (int i = 0; i < 129; ++i) {
                time_ms += 5;
                input.poll();
            }
            time_ms += 4;
            input.poll();
            assert(input.drain_events().empty());
            ++time_ms;
            input.poll();
        }
        auto events = input.drain_events();
        assert(events.size() == 1 && events[0].action == action);
        sample = {};
        close_switch(pin);
        if (!muted) close_switch(mutePin);
        for (int i = 0; i < 3; ++i) {
            time_ms += 5;
            input.poll();
        }
        assert(input.muted() != muted && amp_n != muted);
        assert(input.drain_events().empty());
        bus_error = true;
        time_ms += 1000;
        input.poll();
        assert(input.muted() && amp_n == 1 && input.drain_events().empty());
        bus_error = false;
    }
}

static void set_pins(std::initializer_list<int> closed) {
    sample = {};
    for (int pin : closed) close_switch(pin);
}

static void poll(Input& input, std::initializer_list<int> closed, int count = 1) {
    set_pins(closed);
    for (int i = 0; i < count; ++i) {
        time_ms += 5;
        input.poll();
    }
}

static void expect(Input& input, std::initializer_list<Action> expected = {}) {
    auto events = input.drain_events();
    assert(events.size() == expected.size());
    unsigned i = 0;
    for (Action action : expected) assert(events[i++].action == action);
}

static Input setup(std::initializer_list<int> held = {}) {
    set_pins(held);
    time_ms = 0;
    amp_n = 1;
    bus_error = false;
    Input input;
    assert(input.init() == ESP_OK && input.last_read_ok());
    assert(input.muted() && amp_n == 1);
    return input;
}

static void test_debounce_and_overlap() {
    // At 5 ms, every phase of a 15 ms pulse supplies three matching samples.
    for (int phase = 0; phase < 5; ++phase) {
        for (int duration : {10, 15, 30, 80}) {
            auto input = setup();
            for (int t = 0; t < 100; t += 5) {
                if (phase <= t && t < phase + duration) poll(input, {actionPin});
                else poll(input, {});
            }
            if (duration < 15) expect(input);
            else expect(input, {Action::Action});
        }
    }

    auto input = setup();
    poll(input, {upPin, actionPin});
    poll(input, {upPin});
    poll(input, {upPin, actionPin});  // Bouncing Action cannot delay Up.
    expect(input, {Action::MoveUp});
    poll(input, {upPin, actionPin}, 2);
    expect(input, {Action::Action});
    poll(input, {upPin}, 3);
    expect(input);
    poll(input, {}, 3);
    poll(input, {leftPin, actionPin, undoPin}, 3);
    expect(input, {Action::MoveLeft, Action::Action, Action::Undo});
    poll(input, {actionPin, undoPin}, 3);
    expect(input);
}

static void test_repeat_and_restart() {
    auto input = setup();
    input.set_repeat_interval_ms(50);
    poll(input, {upPin}, 3);
    expect(input, {Action::MoveUp});
    poll(input, {upPin}, 10);
    expect(input, {Action::MoveUp});
    poll(input, {upPin}, 9);
    poll(input, {});  // First raw release lands exactly on a repeat deadline.
    expect(input);
    poll(input, {}, 2);
    poll(input, {upPin}, 3);
    poll(input, {upPin, rightPin}, 3);
    poll(input, {upPin, rightPin}, 10);
    expect(input, {Action::MoveUp, Action::MoveRight, Action::MoveRight});
    poll(input, {upPin}, 3);
    expect(input);

    auto reset = setup({resetPin});  // Already held at boot.
    poll(reset, {resetPin}, 150);
    expect(reset);
    poll(reset, {}, 3);
    poll(reset, {resetPin}, 3 + 129);
    expect(reset);
    poll(reset, {});  // Released at the 650 ms deadline.
    poll(reset, {resetPin}, 150);
    expect(reset);
    poll(reset, {}, 3);
    poll(reset, {resetPin}, 3 + 260);
    expect(reset, {Action::Restart});  // Exactly one event for a continuous hold.
}

static void test_faults_and_mute() {
    auto input = setup();
    poll(input, {});
    assert(input.muted() && amp_n == 1);
    poll(input, {});
    assert(!input.muted() && amp_n == 0);
    poll(input, {mutePin});
    assert(input.muted() && amp_n == 1);
    poll(input, {}, 2);
    assert(input.muted() && amp_n == 1);
    poll(input, {mutePin});
    poll(input, {}, 3);
    assert(!input.muted() && amp_n == 0);

    poll(input, {resetPin, upPin}, 3);
    poll(input, {resetPin, upPin, actionPin}, 2);
    // Invalidate queued moves, partially debounced presses and hold timers.
    bus_error = true;
    poll(input, {});
    assert(!input.last_read_ok() && input.muted() && amp_n == 1);
    expect(input);
    bus_error = false;
    poll(input, {resetPin, upPin, actionPin}, 2);
    assert(input.last_read_ok() && input.muted() && amp_n == 1);
    expect(input);
    poll(input, {resetPin, upPin, actionPin});
    assert(!input.muted() && amp_n == 0);
    expect(input, {Action::Action});
    poll(input, {resetPin, upPin}, 150);
    expect(input);
    poll(input, {}, 3);
    poll(input, {resetPin}, 3 + 130);
    expect(input, {Action::Restart});

    bus_error = true;
    assert(input.init() != ESP_OK);
    assert(!input.last_read_ok() && input.muted() && amp_n == 1);
}

static void test_expander_recovery() {
    using namespace pocket_card;
    regs.fill(0xFF);
    assert(mcp23017_init(true) == ESP_OK && probes == 113);
    Mcp23017GpioSnapshot result{0xAA, 0x55};
    bus_error = true;
    assert(mcp23017_read_gpio(&result) != ESP_OK);
    assert(result.gpio_a == 0xAA && result.gpio_b == 0x55);
    bus_error = false;
    auto input = setup();
    poll(input, {resetPin}, 3 + 129);
    assert(!input.muted());
    // U1 lost its configuration but still ACKs. The failed reconfiguration
    // restores IOCON before failing on GPPUB. It must still be retried.
    regs.fill(0);
    fail_write = 0x0D;
    poll(input, {resetPin});
    assert(!input.last_read_ok() && input.muted() && regs[0x0A] == 0x44);
    fail_write = -1;
    poll(input, {resetPin}, 150);
    assert(input.last_read_ok() && !input.muted());
    expect(input);
    // Even successful immediate recovery must interrupt a continuous hold.
    regs.fill(0);
    poll(input, {});
    assert(!input.last_read_ok() && input.muted());
    poll(input, {}, 3);
    assert(input.last_read_ok() && !input.muted());
    fail_mode_read = true;
    poll(input, {});
    assert(!input.last_read_ok() && input.muted());
    fail_mode_read = false;
}

static void test_mailbox() {
    pocket_card::ControlsMailbox mailbox;
    assert(mailbox.drain().muted);
    // 60 seconds of idle 5 ms samples generate no player wakeups.
    for (int i = 0; i < 12000; ++i) assert(!mailbox.publish({true, true, {}}));
    assert(mailbox.publish({true, false, {}}));
    assert(!mailbox.publish({true, false, {}}));
    assert(mailbox.publish({false, false, {}}));
    assert(!mailbox.publish({false, false, {}}));
    assert(mailbox.publish({true, true, {}}));
    assert(mailbox.drain().read_errors == 2);
    assert(mailbox.publish({true, true, {{Action::MoveLeft}}}));
    mailbox.publish({true, false, {{Action::Action}, {Action::Undo}}});
    auto batch = mailbox.drain();
    assert(batch.count == 3 && !batch.muted && batch.dropped == 0);
    assert(batch.events[0].action == Action::MoveLeft);
    assert(batch.events[1].action == Action::Action);
    assert(batch.events[2].action == Action::Undo);
    batch = mailbox.drain();
    assert(batch.count == 0 && !batch.muted);

    // Discard the old backlog together. Preserve both new simultaneous presses.
    for (int i = 0; i < 32; ++i) mailbox.publish({true, false, {{Action::MoveUp}}});
    mailbox.publish({true, true, {{Action::MoveRight}, {Action::Action}}});
    batch = mailbox.drain();
    assert(batch.count == 2 && batch.dropped == 32 && batch.muted);
    assert(batch.events[0].action == Action::MoveRight);
    assert(batch.events[1].action == Action::Action);

    mailbox.publish({true, false, {{Action::Undo}}});
    mailbox.publish({false, false, {{Action::Restart}}});
    batch = mailbox.drain();
    assert(batch.count == 0 && batch.dropped == 1 && batch.read_errors == 1 && batch.muted);
    batch = mailbox.drain();
    assert(batch.count == 0 && batch.dropped == 0 && batch.read_errors == 0 && batch.muted);
}

static void test_scheduler_gaps() {
    auto input = setup();
    poll(input, {upPin, resetPin}, 3);
    poll(input, {upPin, resetPin, actionPin}, 2);
    time_ms += 800;
    poll(input, {upPin, resetPin, actionPin});
    // The old Up press is valid. Restart and auto-repeat cannot survive
    // the missing samples. Action must debounce anew after the gap.
    assert(input.last_read_ok() && input.muted());
    expect(input, {Action::MoveUp});
    poll(input, {upPin, resetPin, actionPin}, 2);
    assert(!input.muted());
    expect(input, {Action::Action});
    poll(input, {upPin, resetPin}, 150);
    expect(input);
    poll(input, {}, 3);

    // Normal jitter is tolerated. More than four sample periods breaks a hold.
    poll(input, {resetPin}, 3 + 126);
    time_ms += 15;
    poll(input, {resetPin});  // 20 ms after the previous sample.
    expect(input, {Action::Restart});
    poll(input, {}, 3);
    poll(input, {resetPin}, 3 + 126);
    time_ms += 16;
    poll(input, {resetPin});  // 21 ms after the previous sample.
    expect(input);
}

static void test_slow_player() {
    auto input = setup();
    input.set_repeat_interval_ms(50);
    pocket_card::ControlsMailbox mailbox;
    const auto sample_for = [&](std::initializer_list<int> closed, int count) {
        for (int i = 0; i < count; ++i) {
            poll(input, closed);
            mailbox.publish(input.drain_update());
        }
    };
    const auto expect_batch = [&](std::initializer_list<Action> expected, bool repeat = false) {
        const auto batch = mailbox.drain();
        assert(batch.count == expected.size() && !batch.dropped && !batch.read_errors);
        assert(batch.is_repeat == repeat);
        unsigned i = 0;
        for (auto action : expected) assert(batch.events[i++].action == action);
    };
    sample_for({upPin}, 3);
    expect_batch({Action::MoveUp});
    sample_for({upPin}, 400);  // 40 repeat deadlines during a 2 s stall.
    expect_batch({Action::MoveUp}, true);
    expect_batch({});
    sample_for({upPin}, 10);
    sample_for({}, 1);         // Cancel the queued repeat on the first release.
    expect_batch({});
    sample_for({}, 2);

    // Keep distinct taps of the same key, even if a repeat or a release
    // lands before the player drains the batch.
    sample_for({upPin}, 3);
    sample_for({}, 3);
    sample_for({upPin}, 30);
    sample_for({upPin, actionPin}, 3);
    sample_for({upPin}, 40);
    expect_batch({Action::MoveUp, Action::MoveUp, Action::Action});
    sample_for({upPin}, 10);
    sample_for({upPin, rightPin}, 3);
    expect_batch({Action::MoveRight});
    sample_for({rightPin}, 10);
    time_ms += 800;
    sample_for({rightPin}, 1);
    expect_batch({});
}

int main() {
    test_expander_recovery();
    run();
    test_debounce_and_overlap();
    test_repeat_and_restart();
    test_faults_and_mute();
    test_mailbox();
    test_scheduler_gaps();
    test_slow_player();
}
