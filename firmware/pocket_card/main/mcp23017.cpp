#include "mcp23017.hpp"

#include "board_pins.hpp"

#include "driver/i2c_master.h"
#include "esp_check.h"
#include "esp_log.h"

namespace pocket_card {
namespace {

constexpr const char* kTag = "mcp23017";
constexpr uint8_t kRegIocon = 0x0A;
constexpr uint8_t kMirrorOpenDrain = 0x44;
constexpr uint8_t kRegGpioA = 0x12;

i2c_master_bus_handle_t g_bus = nullptr;
i2c_master_dev_handle_t g_dev = nullptr;
constexpr uint8_t g_addr = kMcp23017AddrDefault;
bool g_ready = false;
bool g_reconfigure = false;

bool probe_address(uint8_t addr) {
    return i2c_master_probe(g_bus, addr, 200) == ESP_OK;
}

esp_err_t write_reg(uint8_t reg, uint8_t value) {
    const uint8_t payload[2] = {reg, value};
    return i2c_master_transmit(g_dev, payload, sizeof(payload), 50);
}

esp_err_t read_regs(uint8_t reg, uint8_t* data, size_t count) {
    return i2c_master_transmit_receive(g_dev, &reg, 1, data, count, 50);
}

esp_err_t configure_device() {
    // U1 can stay powered through a host reset. 0x05 clears BANK in BANK=1
    // and harmlessly disables GPINTENB in BANK=0. Restore active-low reads.
    ESP_RETURN_ON_ERROR(write_reg(0x05, 0x00), kTag, "select BANK=0");
    ESP_RETURN_ON_ERROR(write_reg(kRegIocon, kMirrorOpenDrain), kTag, "IOCON");
    ESP_RETURN_ON_ERROR(write_reg(0x02, 0x00), kTag, "IPOLA");
    ESP_RETURN_ON_ERROR(write_reg(0x03, 0x00), kTag, "IPOLB");
    // Never use GPx7 as an input. Both pins are NC on rev B.
    ESP_RETURN_ON_ERROR(write_reg(0x00, 0x7F), kTag, "IODIRA");
    ESP_RETURN_ON_ERROR(write_reg(0x01, 0x7F), kTag, "IODIRB");
    // External 10k pull-ups on the nine switches. Bias the spare inputs too.
    ESP_RETURN_ON_ERROR(write_reg(0x0C, 0x00), kTag, "GPPUA");
    ESP_RETURN_ON_ERROR(write_reg(0x0D, 0x7C), kTag, "GPPUB");
    ESP_RETURN_ON_ERROR(write_reg(0x08, 0), kTag, "INTCONA");
    ESP_RETURN_ON_ERROR(write_reg(0x09, 0), kTag, "INTCONB");
    ESP_RETURN_ON_ERROR(write_reg(0x04, 0x7F), kTag, "GPINTENA");
    ESP_RETURN_ON_ERROR(write_reg(0x05, 0x03), kTag, "GPINTENB");
    uint8_t mode = 0;
    ESP_RETURN_ON_ERROR(read_regs(kRegIocon, &mode, 1), kTag, "read IOCON");
    return mode == kMirrorOpenDrain ? ESP_OK : ESP_ERR_INVALID_RESPONSE;
}

} // namespace

esp_err_t mcp23017_init(bool scan_bus) {
    if (g_ready) {
        return ESP_OK;
    }

    if (g_bus == nullptr) {
        const i2c_master_bus_config_t bus_config = {
            .i2c_port = I2C_NUM_0,
            .sda_io_num = kI2cSda,
            .scl_io_num = kI2cScl,
            .clk_source = I2C_CLK_SRC_DEFAULT,
            .glitch_ignore_cnt = 7,
            .intr_priority = 0,
            .trans_queue_depth = 0,
            .flags =
                {
                    .enable_internal_pullup = 1,
                },
        };
        ESP_RETURN_ON_ERROR(i2c_new_master_bus(&bus_config, &g_bus), kTag, "i2c bus");
    }

    if (scan_bus) {
        for (uint8_t addr = 0x08; addr < 0x78; ++addr) {
            if (probe_address(addr)) {
                ESP_LOGI(kTag, "I2C response at 0x%02X", addr);
            }
        }
    }
    if (!probe_address(g_addr)) {
        ESP_LOGE(kTag, "MCP23017 missing at strapped address 0x20");
        return ESP_ERR_NOT_FOUND;
    }

    if (g_dev != nullptr) {
        (void)i2c_master_bus_rm_device(g_dev);
        g_dev = nullptr;
    }

    const i2c_device_config_t dev_config = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = g_addr,
        .scl_speed_hz = 400000,
    };
    ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(g_bus, &dev_config, &g_dev), kTag, "add device");
    ESP_RETURN_ON_ERROR(configure_device(), kTag, "configure");
    g_ready = true;
    ESP_LOGI(kTag, "ready at 0x%02X", g_addr);
    return ESP_OK;
}

uint8_t mcp23017_address() {
    return g_addr;
}

esp_err_t mcp23017_read_gpio(Mcp23017GpioSnapshot* snapshot) {
    if (!g_ready || snapshot == nullptr) {
        return ESP_ERR_INVALID_STATE;
    }
    // Check IOCON even when the bus ACKs. A reset of just the expander
    // loses interrupt, pull-up and pin direction settings silently.
    uint8_t mode = 0;
    const esp_err_t status = read_regs(kRegIocon, &mode, 1);
    if (status != ESP_OK) {
        g_reconfigure = true;
        return status;
    }
    if (g_reconfigure || mode != kMirrorOpenDrain) {
        const esp_err_t recovery = configure_device();
        g_reconfigure = recovery != ESP_OK;
        if (recovery != ESP_OK) return recovery;
        // A silent reset breaks the continuity of a hold just like a NACK.
        if (mode != kMirrorOpenDrain) return ESP_ERR_INVALID_STATE;
    }

    // BANK=0, SEQOP=0. One sequential read acknowledges both banks.
    // Publish neither port unless the complete transfer succeeded.
    uint8_t ports[2]{};
    const esp_err_t result = read_regs(kRegGpioA, ports, sizeof(ports));
    if (result != ESP_OK) {
        g_reconfigure = true;
        return result;
    }
    *snapshot = {ports[0], ports[1]};
    return ESP_OK;
}

} // namespace pocket_card
