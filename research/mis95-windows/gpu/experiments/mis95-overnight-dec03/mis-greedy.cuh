// One warp evaluates the exact MIS greedy cost of one board. Tile order and
// nearest-target ties follow the native solver's column-major order.
__device__ bool misMatches(const u32* game,const u32* cell,u32 mask,bool aggregate,u32 words){
    bool any=false;
    for(u32 w=0;w<words;w++){
        const u32 wanted=game[mask+w],bits=cell[w]&wanted;
        if(aggregate && bits!=wanted)return false;
        any|=bits!=0;
    }
    return aggregate||any;
}
__device__ u32 misWarpMin(u32 x){
    for(int d=16;d;d>>=1){u32 other=__shfl_xor_sync(0xffffffffu,x,d);x=x<other?x:other;}
    return x;
}
__device__ int misGreedyCost(const u32* game,const u32* board,const u32* full){
    const u32 lane=threadIdx.x;
    const u32 cells=game[1]*game[2],height=game[2],words=game[23];
    __shared__ unsigned char subject[512],target[512],taken[512];
    int total=0;
    for(u32 c=0;c<game[22];c++){
        const u32* win=game+game[21]+5*c;
        bool plain=true;
        for(u32 w=0;w<words;w++){
            const u32 remaining=game[4]-32*w;
            const u32 valid=full?full[w]:(remaining>=32?UINT32_MAX:(1u<<remaining)-1);
            plain&=game[win[2]+w]==valid;
        }
        if(win[0]==2 && plain)continue;
        u32 matched=0;
        for(u32 t=lane;t<cells;t+=32){
            const u32* cell=board+size_t(t)*words;
            subject[t]=misMatches(game,cell,win[1],win[3]!=0,words);
            target[t]=misMatches(game,cell,win[2],win[4]!=0,words);
            taken[t]=0;
            matched+=subject[t]&&(plain||target[t]);
        }
        __syncwarp();
        if(win[0]==0 || (win[0]==1 && plain)){
            for(int d=16;d;d>>=1)matched+=__shfl_xor_sync(0xffffffffu,matched,d);
            total+=win[0]==0?int(matched):int(!matched);
            __syncwarp();continue;
        }
        u32 closest=UINT32_MAX;
        for(u32 left=0;left<cells;left++){
            if(!subject[left] || (win[0]==2 && target[left]))continue;
            u32 best=UINT32_MAX;
            for(u32 right=lane;right<cells;right+=32){
                if(!target[right] || taken[right])continue;
                const u32 dx=left/height>right/height?left/height-right/height:right/height-left/height;
                const u32 dy=left%height>right%height?left%height-right%height:right%height-left%height;
                const u32 key=((dx+dy)<<9)|right;
                best=best<key?best:key;
            }
            best=misWarpMin(best);
            if(best==UINT32_MAX)continue;
            if(win[0]==1){closest=closest<(best>>9)?closest:(best>>9);if(!closest)break;}
            else{total+=best>>9;if(lane==0)taken[best&511]=1;__syncwarp();}
        }
        if(win[0]==1 && closest!=UINT32_MAX)total+=closest;
        __syncwarp();
    }
    return total;
}
__global__ void misGreedyRanks(const u32* game,const u32* all,const u32* full,u32 count,int* output){
    const u32 i=blockIdx.x;
    if(i>=count)return;
    const int cost=misGreedyCost(game,all+size_t(i)*game[1]*game[2]*game[23],full);
    if(threadIdx.x==0)output[i]=cost;
}

