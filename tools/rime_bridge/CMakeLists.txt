cmake_minimum_required(VERSION 3.20)

project(best_input_rime_bridge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_path(
  RIME_INCLUDE_DIR
  NAMES rime_api.h
  HINTS
    ENV RIME_PREFIX
    /opt/homebrew/opt/librime
    /usr/local/opt/librime
  PATH_SUFFIXES include
)

find_library(
  RIME_LIBRARY
  NAMES rime
  HINTS
    ENV RIME_PREFIX
    /opt/homebrew/opt/librime
    /usr/local/opt/librime
  PATH_SUFFIXES lib
)

if(NOT RIME_INCLUDE_DIR OR NOT RIME_LIBRARY)
  message(FATAL_ERROR "librime was not found. Install it with: brew install librime")
endif()

get_filename_component(RIME_LIBRARY_DIR "${RIME_LIBRARY}" DIRECTORY)

add_executable(best-input-rime-bridge main.cpp)
target_include_directories(best-input-rime-bridge PRIVATE "${RIME_INCLUDE_DIR}")
target_link_libraries(best-input-rime-bridge PRIVATE "${RIME_LIBRARY}")
target_compile_options(best-input-rime-bridge PRIVATE -Wall -Wextra -Wpedantic)

set_target_properties(
  best-input-rime-bridge
  PROPERTIES
    BUILD_RPATH "${RIME_LIBRARY_DIR}"
    INSTALL_RPATH "${RIME_LIBRARY_DIR}"
)
