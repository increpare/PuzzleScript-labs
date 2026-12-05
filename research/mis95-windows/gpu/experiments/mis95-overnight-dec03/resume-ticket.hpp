// Private worker protocol. The digest binds a portable primary result to both
// compiled sources, the canonical solver grid and the original primary options.
#include <windows.h>
#include <bcrypt.h>
#pragma comment(lib, "bcrypt.lib")

static std::string digest(const std::string& bytes) {
    unsigned char hash[32];
    const auto status = BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0,
        reinterpret_cast<PUCHAR>(const_cast<char*>(bytes.data())),
        static_cast<ULONG>(bytes.size()), hash, sizeof(hash));
    require(status == 0, "Primary digest failed");
    static constexpr char hex[] = "0123456789abcdef";
    std::string result;
    for (auto byte : hash) {
        result.push_back(hex[byte >> 4]);
        result.push_back(hex[byte & 15]);
    }
    return result;
}

static std::string compiledDigest, originalDigest;

struct PrimaryContext {
    int width, height;
    const std::vector<int32_t>& grid;
    int64_t time, cap;
    int deterministic;

    std::string signature(const J& payload) const {
        std::ostringstream stream;
        stream << "mis95-primary-v1/" << compiledDigest << "/" << originalDigest
               << "/" << width << "/" << height << "/" << time << "/" << cap
               << "/" << deterministic << "/";
        stream.write(reinterpret_cast<const char*>(grid.data()), grid.size() * sizeof(int32_t));
        json(stream, payload);
        return digest(stream.str());
    }

    J capture() const {
        const J payload(J::Object{
            {"expanded", ji(static_cast<int64_t>(misw_result_expanded()))},
            {"elapsedMs", ji(static_cast<int64_t>(misw_result_primary_elapsed_ms()))},
            {"moves", solution()}
        });
        return J(J::Object{{"primary", payload}, {"digest", J(signature(payload))}});
    }

    puzzlescript::search::DifficultyResult restore(const J& ticket) const {
        const J& payload = field(ticket, "primary");
        require(signature(payload) == field(ticket, "digest").asString(), "Primary continuation mismatch");
        puzzlescript::search::DifficultyResult saved;
        saved.solved = true;
        saved.primaryStatus = PS_SOLVE_STATUS_SOLVED;
        saved.primaryExpanded = field(payload, "expanded").asInteger();
        saved.primaryElapsedMs = field(payload, "elapsedMs").asInteger();
        require(saved.primaryExpanded >= 0 && saved.primaryElapsedMs >= 0, "Invalid saved primary counters");
        for (const auto& input : field(payload, "moves").asArray()) {
            const auto move = input.asInteger();
            require(move >= 0 && move <= 4, "Invalid saved primary move");
            saved.solution.push_back(static_cast<ps_input>(move));
        }
        saved.breakdown.expandedPortfolio = saved.primaryExpanded;
        saved.breakdown.difficulty = saved.primaryExpanded;
        saved.breakdown.difficultyAlgorithm = "Portfolio";
        return saved;
    }
};
