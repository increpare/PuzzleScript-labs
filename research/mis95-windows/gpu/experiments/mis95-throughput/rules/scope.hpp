#pragma once
#include <cstdint>
namespace mis_rules {
// A worker runs the portfolio and refinements for one candidate sequentially.
// Never share interpreted transitions between different candidate levels.
inline thread_local uint64_t serial=0,active=0;
struct Assessment {
    uint64_t prior=active;
    Assessment(){active=++serial;}
    ~Assessment(){active=prior;}
};
}
