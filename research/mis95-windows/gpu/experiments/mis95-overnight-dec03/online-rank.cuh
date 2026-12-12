#include "mis-greedy.cuh"
__global__ void production_mis_rank(const u32* game,Layout l,const Query* queries,const u32* keys,
    u32* heuristic,u32* priority,u32 capacity,u32 kw,u32 slots){
    const u32 qi=blockIdx.x/slots,offset=blockIdx.x%slots;
    const auto& q=queries[qi];const u32 id=q.queued_count+offset;
    if(id>=q.count)return;
    const size_t index=size_t(qi)*capacity+id;
    const u32 stride=l.compact_nodes?8+l.CELL_CAP*l.OBJ_WORDS:kw;
    const u32* board=keys+index*stride+(l.compact_nodes?8:72);
    const int cost=misGreedyCost(game,board,nullptr);
    if(threadIdx.x==0){heuristic[index]=cost;priority[index]=cost;}
}

