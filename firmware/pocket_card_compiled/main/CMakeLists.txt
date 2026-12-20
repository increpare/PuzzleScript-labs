if(NOT DEFINED PS_NATIVE_DIR AND DEFINED ENV{PS_NATIVE_DIR})
    set(PS_NATIVE_DIR "$ENV{PS_NATIVE_DIR}")
endif()
if(NOT DEFINED PS_CARTRIDGE_DIR AND DEFINED ENV{PS_CARTRIDGE_DIR})
    set(PS_CARTRIDGE_DIR "$ENV{PS_CARTRIDGE_DIR}")
endif()
if(NOT DEFINED PS_NATIVE_DIR OR NOT EXISTS "${PS_NATIVE_DIR}/include/puzzlescript/gba.h")
    message(FATAL_ERROR "PS_NATIVE_DIR must point at the PuzzleScript-labs native directory")
endif()
if(NOT DEFINED PS_CARTRIDGE_DIR
    OR NOT EXISTS "${PS_CARTRIDGE_DIR}/generated_registry.cpp"
    OR NOT EXISTS "${PS_CARTRIDGE_DIR}/generated_sources.cmake")
    message(FATAL_ERROR "PS_CARTRIDGE_DIR must contain a generated Pocket Card cartridge registry")
endif()

include("${PS_CARTRIDGE_DIR}/generated_sources.cmake")
if(NOT PS_CARTRIDGE_SOURCES)
    message(FATAL_ERROR "PS_CARTRIDGE_DIR contains no cartridge sources")
endif()

idf_component_register(
    SRCS
        "app_main.c"
        "ps_ambient_led.cpp"
        "ps_audio.c"
        "ps_input.c"
        "ps_mixer.c"
        "ps_persistence.c"
        "ps_profile.c"
        "ps_render.c"
        "ps_runtime.cpp"
        "ps_serial.c"
        "${PS_NATIVE_DIR}/src/gba/core.cpp"
        "${PS_NATIVE_DIR}/src/gba/rule_runtime_stubs.cpp"
        "${PS_CARTRIDGE_DIR}/generated_registry.cpp"
        ${PS_CARTRIDGE_SOURCES}
    INCLUDE_DIRS
        "."
        "${PS_NATIVE_DIR}/include"
        "${PS_NATIVE_DIR}/src"
        "${PS_CARTRIDGE_DIR}"
    EMBED_FILES "${PS_CARTRIDGE_DIR}/pocket_audio.bin"
    REQUIRES
        esp_codec_dev
        esp_driver_gpio
        esp_driver_i2c
        esp_driver_i2s
        esp_driver_spi
        esp_driver_usb_serial_jtag
        esp_lcd
        esp_timer
        led_strip
        nvs_flash
)

target_compile_features(${COMPONENT_LIB} PRIVATE cxx_std_20)
target_compile_definitions(${COMPONENT_LIB} PRIVATE
    PS_MASK_WORD_BITS=32
    PS_INTERPRETER_OBJECT_CELL_INDEX=1
)
target_compile_options(${COMPONENT_LIB} PRIVATE
    $<$<COMPILE_LANGUAGE:CXX>:-Wno-missing-field-initializers>
    $<$<COMPILE_LANGUAGE:CXX>:-Wno-unused-parameter>
    $<$<COMPILE_LANGUAGE:CXX>:-Wno-sign-compare>
)
