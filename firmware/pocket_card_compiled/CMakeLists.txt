cmake_minimum_required(VERSION 3.16)

set(IDF_TARGET "esp32s3" CACHE STRING "ESP-IDF target")
# The local EIM profile is shared with the ESP32-P4 target. Keep the S3 tools
# first for compiler checks performed during CMake configuration.
set(ENV{PATH} "C:/Espressif/tools/ninja/1.12.1;C:/Espressif/tools/xtensa-esp-elf/esp-15.2.0_20251204/xtensa-esp-elf/bin;$ENV{PATH}")
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(pocket_card_puzzlescript)
