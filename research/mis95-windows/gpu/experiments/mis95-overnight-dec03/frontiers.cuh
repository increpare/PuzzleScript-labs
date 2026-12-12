// Independent native-order frontiers over a common, settled-state edge store.
struct GraphLane {
    uint32_t cap,weight,actions[5],actionCount;
};
struct SearchEntry {
    int state,parent,action,depth,priority;
};
struct FrontierResult {
    int expanded,solved,pathSize,error,requests;
};
__device__ bool precedes(int a,int b,const SearchEntry* nodes){
    return nodes[a].priority<nodes[b].priority || (nodes[a].priority==nodes[b].priority && a<b);
}
__device__ void insertEntry(int* heap,int& size,int node,const SearchEntry* nodes){
    int i=size++;
    while(i){int p=(i-1)/2;if(!precedes(node,heap[p],nodes))break;heap[i]=heap[p];i=p;}
    heap[i]=node;
}
__device__ int removeEntry(int* heap,int& size,const SearchEntry* nodes){
    const int first=heap[0],last=heap[--size];int i=0;
    while(2*i+1<size){
        int child=2*i+1;
        if(child+1<size && precedes(heap[child+1],heap[child],nodes))child++;
        if(!precedes(heap[child],last,nodes))break;
        heap[i]=heap[child];i=child;
    }
    if(size)heap[i]=last;
    return first;
}
__global__ void dualFrontier(const int* scores,const int* edges,int states,
    const GraphLane* lanes,int* best,int* heaps,SearchEntry* entries,int capacity,
    unsigned* usage,int* popped,int* reversePaths,int outputStride,FrontierResult* outcomes){
    const int lane=threadIdx.x;
    if(lane>=2 || blockIdx.x!=0)return;
    const auto cfg=lanes[lane];auto& r=outcomes[lane];int size=0,created=1;
    auto* depth=best+size_t(lane)*states;auto* heap=heaps+size_t(lane)*capacity;
    auto* nodes=entries+size_t(lane)*capacity;auto* path=reversePaths+size_t(lane)*outputStride;
    depth[0]=0;nodes[0]={0,-1,-1,0,lane?scores[1]*int(cfg.weight):scores[0]};insertEntry(heap,size,0,nodes);
    while(size){
        const int ni=removeEntry(heap,size,nodes);const auto parent=nodes[ni];
        if(lane && depth[parent.state]<parent.depth)continue;
        if(r.expanded>=cfg.cap)return;
        popped[size_t(lane)*outputStride+r.expanded++]=parent.state;
        for(int i=0;i<cfg.actionCount;i++){
            const int a=cfg.actions[i],at=parent.state*5+a,dest=edges[at];r.requests++;
            atomicOr(usage+at,1u<<lane);
            if(dest==-1){r.error=1;return;}
            if(dest==-3)continue;
            if(dest==-2){
                r.solved=1;path[r.pathSize++]=a;
                for(int p=ni;p>=0 && nodes[p].parent>=0;p=nodes[p].parent){
                    if(r.pathSize>=outputStride){r.error=2;return;}
                    path[r.pathSize++]=nodes[p].action;
                }
                return;
            }
            if(dest<0 || dest>=states){r.error=3;return;}
            const int nextDepth=parent.depth+1;
            if(depth[dest]>=0 && (!lane || depth[dest]<=nextDepth))continue;
            const int h=scores[dest*2+lane];if(h<0){r.error=4;return;}
            if(created>=capacity){r.error=5;return;}
            depth[dest]=nextDepth;
            nodes[created]={dest,ni,a,nextDepth,lane?nextDepth+int(cfg.weight)*h:h};
            insertEntry(heap,size,created,nodes);created++;
        }
    }
}
