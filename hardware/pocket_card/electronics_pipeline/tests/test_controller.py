"""Check electrical intent independently of KiCad's symbol/footprint parity."""

import csv
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from hardware.pocket_card.case.export_smt import PARTS, export_kicad_pos, write_bom, write_cpl
from hardware.pocket_card.electronics_pipeline.inventory import inventory_project
from hardware.pocket_card.electronics_pipeline.paths import BOARD, ELECTRONICS_DIR, REPO_ROOT


class ControllerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        inventory = inventory_project(ELECTRONICS_DIR)
        cls.nets = inventory.schematic.nets
        cls.footprints = inventory.board.footprints

    def test_supply_and_cable_endpoints(self):
        for net, expected in {
            "BAT_P": "J3.1 Q1.3",
            "BAT_SW": "J4.1 Q2.3",
            "SOURCE": "Q1.2 Q2.2 R6.1",
            "GATE": "Q1.1 Q2.1 R6.2 R7.1",
            "PWR_EN": "R7.2 SW9.1",
            "SCL": "J1.3 U1.12 R2.2 TP3.1",
            "SDA": "J1.4 U1.13 R3.2 TP4.1",
            "INT": "J2.1 R4.1 R5.2 TP5.1",
            "INTA": "U1.20 R4.2",
            "INTB": "U1.19 TP7.1",
        }.items():
            self.assertCountEqual(self.nets[net], expected.split(), net)
        for net, endpoints in {
            "GND": "J1.2 J3.2 J4.2 U1.10 U1.15 U1.16 U1.17 C1.2 TP2.1 SW9.2",
            "+3V3": "J1.1 U1.9 U1.18 C1.1 TP1.1 R2.1 R3.1 R5.1",
        }.items():
            self.assertTrue(set(endpoints.split()) <= set(self.nets[net]), net)
        for ref, pins in {"J2": "2 3 4", "U1": "8 28", "SW9": "3", "SW10": "3"}.items():
            for pin in pins.split():
                self.assertIsNone(self.footprints[ref].pads[pin][0].net)
        self.assertEqual(set(self.footprints) - set(PARTS), {
            "D1", "R2", "R3", "R16", "H1", "H2", *(f"TP{i}" for i in range(1, 8))
        })

    @unittest.skipUnless(shutil.which("kicad-cli"), "KiCad CLI unavailable")
    def test_assembly_positions_use_one_board_origin(self):
        # A bottom X reflection would put the entire connector row off the board.
        with tempfile.TemporaryDirectory() as tmp:
            cpl = Path(write_cpl(export_kicad_pos(BOARD, tmp), tmp))
            bom = Path(write_bom(tmp))
            for path in (bom, cpl):
                self.assertNotIn(b"\r", path.read_bytes())
            with bom.open(newline="") as stream:
                self.assertCountEqual(
                    [ref for row in csv.DictReader(stream) for ref in row["Designator"].split(",")],
                    PARTS.keys(),
                )
            with cpl.open(newline="") as stream:
                placements = list(csv.DictReader(stream))
        self.assertCountEqual([row["Designator"] for row in placements], PARTS.keys())
        for row in placements:
            with self.subTest(ref=row["Designator"]):
                fp = self.footprints[row["Designator"]]
                self.assertAlmostEqual(float(row["Mid X"]), fp.x_mm, places=4)
                self.assertAlmostEqual(float(row["Mid Y"]), -fp.y_mm, places=4)
                self.assertEqual(row["Layer"], {"F.Cu": "top", "B.Cu": "bottom"}[fp.layer])
                self.assertAlmostEqual((float(row["Rotation"]) - fp.rotation_deg) % 360, 0)

    def test_controls_from_native_netlist(self):
        # The test drives the physical expander pins extracted from KiCad.
        # The production map independently translates samples to player actions.
        compiler = shutil.which("c++")
        if compiler is None:
            self.skipTest("C++ host compiler unavailable")
        cases = []
        pins = {}
        for i, (name, action) in enumerate((
            ("UP", "MoveUp"), ("DOWN", "MoveDown"), ("LEFT", "MoveLeft"),
            ("RIGHT", "MoveRight"), ("ACTION", "Action"), ("UNDO", "Undo"),
            ("RESET", "Restart"), ("MENU", "OpenMenu"), ("MUTE", None),
        )):
            sw = f"SW{i + 1 if action else 10}"
            resistor = f"R{i + 7 if i else 1}"
            self.assertEqual(self.footprints[resistor].value, "10k")
            self.assertIn(f"{resistor}.1", self.nets["+3V3"])
            self.assertIn(f"{sw}.2", self.nets["GND"])
            endpoints = self.nets[f"SIG_{name}"]
            pin, = [int(node.split(".")[1]) for node in endpoints if node.startswith("U1.")]
            expected = [f"U1.{pin}", f"{sw}.1", f"{resistor}.2"]
            if name == "UP":
                expected.append("TP6.1")
            self.assertCountEqual(endpoints, expected)
            self.assertIn(pin, [*range(1, 8), *range(21, 28)])
            pins[name.lower()] = pin
            if action:
                cases.append(f"    exercise({pin}, Action::{action});")
        main = REPO_ROOT / "firmware/pocket_card/main"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "driver").mkdir()
            (root / "driver/gpio.h").write_text("""
using gpio_num_t = int;
enum { GPIO_NUM_1=1, GPIO_NUM_2=2, GPIO_NUM_15=15, GPIO_NUM_16=16,
       GPIO_NUM_10=10, GPIO_NUM_11=11, GPIO_NUM_12=12, GPIO_NUM_13=13, GPIO_NUM_45=45, GPIO_NUM_46=46 };
int gpio_set_level(gpio_num_t, int);
""")
            (root / "esp_err.h").write_text("""
#pragma once
#include <cassert>
using esp_err_t = int;
constexpr int ESP_OK = 0;
constexpr int ESP_ERR_INVALID_STATE = 1;
constexpr int ESP_ERR_NOT_FOUND = 2;
constexpr int ESP_ERR_INVALID_RESPONSE = 3;
#define ESP_ERROR_CHECK(expr) assert((expr) == ESP_OK)
""")
            (root / "esp_check.h").write_text("""
#define ESP_RETURN_ON_ERROR(expr, ...) do { const auto err = (expr); if (err) return err; } while (0)
""")
            (root / "driver/i2c_master.h").write_text("""
#pragma once
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"
using i2c_master_bus_handle_t = void*;
using i2c_master_dev_handle_t = void*;
enum { I2C_NUM_0 = 0, I2C_CLK_SRC_DEFAULT = 1, I2C_ADDR_BIT_LEN_7 = 7 };
struct i2c_master_bus_config_t {
    int i2c_port, sda_io_num, scl_io_num, clk_source, glitch_ignore_cnt, intr_priority, trans_queue_depth;
    struct { int enable_internal_pullup; } flags;
};
struct i2c_device_config_t { int dev_addr_length, device_address, scl_speed_hz; };
esp_err_t i2c_new_master_bus(const i2c_master_bus_config_t*, void**);
esp_err_t i2c_master_probe(void*, uint8_t, int);
esp_err_t i2c_master_bus_add_device(void*, const i2c_device_config_t*, void**);
esp_err_t i2c_master_bus_rm_device(void*);
esp_err_t i2c_master_transmit(void*, const uint8_t*, size_t, int);
esp_err_t i2c_master_transmit_receive(void*, const uint8_t*, size_t, uint8_t*, size_t, int);
""")
            (root / "esp_timer.h").write_text("int64_t esp_timer_get_time();\n")
            (root / "esp_log.h").write_text(
                "#define ESP_LOGI(...) ((void)0)\n#define ESP_LOGE(...) ((void)0)\n"
            )
            (root / "pins.hpp").write_text(
                "".join(f"constexpr int {key}Pin = {pin};\n" for key, pin in pins.items())
                + "void run() {\n" + "\n".join(cases) + "\n}\n"
            )
            subprocess.run([
                compiler, "-std=c++20", "-I", tmp, "-I", main,
                "-I", REPO_ROOT / "firmware/esp32p4/main", "-I", REPO_ROOT / "native/include",
                Path(__file__).with_name("controller_host.cpp"),
                main / "controls_input.cpp", main / "mcp23017.cpp",
                "-o", root / "host",
            ], check=True)
            subprocess.run([root / "host"], check=True)
