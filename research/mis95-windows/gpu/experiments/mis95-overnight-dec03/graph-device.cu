#define PS_CUDA_FORCE_INLINE 1
#define main unused_legacy_entry
#include "runner.cu"
#undef main
#include <algorithm>
#include <array>
#include <filesystem>
#include <unordered_map>
#include "frontiers.cuh"
#include "mis-greedy.cuh"

struct GoldenLane { GraphLane cfg{}; bool solved=false; u32 expanded=0; std::vector<u32> path,pops; };
struct ReferenceGraph {
    u32 width,height,count,words;std::array<GoldenLane,2> lanes;
    std::vector<int> scores,edges;std::vector<u32> boards;
};
static ReferenceGraph readGraph(const std::string& file){
    std::ifstream in(file,std::ios::binary);
    auto word=[&](){u32 v=0;in.read(reinterpret_cast<char*>(&v),4);require(bool(in),"Truncated reference graph");return v;};
    require(word()==0x3147534d && word()==1 && word()==1,"Invalid reference graph "+file);
    ReferenceGraph g{};g.width=word();g.height=word();g.count=word();g.words=word();
    require(g.width && g.height && g.count>0 && g.count<100000 && g.words>0 && g.words<8192,"Reference limits");
    for(auto& l:g.lanes){
        l.cfg.cap=word();l.cfg.weight=word();l.solved=word()!=0;l.expanded=word();l.cfg.actionCount=word();
        require(l.cfg.cap>0 && l.cfg.cap<=100000 && l.cfg.actionCount<=5,"Lane limits");
        for(unsigned j=0;j<l.cfg.actionCount;j++){l.cfg.actions[j]=word();require(l.cfg.actions[j]<5,"Action");}
        auto sequence=[&](std::vector<u32>& v){const u32 n=word();require(n<=l.cfg.cap+1,"Lane sequence bounds");for(u32 j=0;j<n;j++)v.push_back(word());};
        sequence(l.path);sequence(l.pops);require(l.pops.size()==l.expanded,"Native graph pop trace");
    }
    for(u32 n=0;n<g.count;n++){
        for(int i=0;i<2;i++)g.scores.push_back(static_cast<int32_t>(word()));
        for(int i=0;i<5;i++)g.edges.push_back(static_cast<int32_t>(word()));
        for(u32 i=0;i<g.words;i++)g.boards.push_back(word());
    }
    require(in.peek()==std::char_traits<char>::eof(),"Unexpected reference bytes");
    return g;
}
template<class T> void upload(DevMem<T>& mem,const std::vector<T>& src){
    require(src.size()<=mem.n,"Graph upload overflow");ck(cudaMemcpy(mem.p,src.data(),src.size()*sizeof(T),cudaMemcpyHostToDevice));
}
template<class T> std::vector<T> get(const DevMem<T>& mem,size_t count){
    require(count<=mem.n,"Graph read bounds");std::vector<T> result(count);ck(cudaMemcpy(result.data(),mem.p,count*sizeof(T),cudaMemcpyDeviceToHost));return result;
}
struct Traversal {std::vector<u32> masks;u32 requests=0;};
static Traversal compareFrontiers(const ReferenceGraph& g,const std::vector<int>& edges){
    const u32 stride=std::max(g.lanes[0].cfg.cap,g.lanes[1].cfg.cap)+2, capacity=stride*5+2;
    DevMem<int> h(g.scores.size()),e(edges.size()),best(g.count*2),heap(capacity*2),pops(stride*2),paths(stride*2);
    DevMem<SearchEntry> nodes(capacity*2);DevMem<u32> use(g.count*5);DevMem<FrontierResult> r(2);DevMem<GraphLane> cfg(2);
    upload(h,g.scores);upload(e,edges);upload(cfg,std::vector<GraphLane>{g.lanes[0].cfg,g.lanes[1].cfg});
    ck(cudaMemset(best.p,0xff,best.n*4));ck(cudaMemset(use.p,0,use.n*4));ck(cudaMemset(r.p,0,2*sizeof(FrontierResult)));
    dualFrontier<<<1,2>>>(h.p,e.p,g.count,cfg.p,best.p,heap.p,nodes.p,capacity,use.p,pops.p,paths.p,stride,r.p);
    ck(cudaGetLastError());const auto results=get(r,2);const auto popped=get(pops,pops.n),reverse=get(paths,paths.n);
    Traversal audit{get(use,use.n),0};
    for(u32 lane=0;lane<2;lane++){
        const auto& gold=g.lanes[lane];const auto& observed=results[lane];
        require(observed.error==0,"Device traversal missing data, lane "+std::to_string(lane)+" error "+std::to_string(observed.error));
        require((observed.solved!=0)==gold.solved && u32(observed.expanded)==gold.expanded,"Different lane outcome");
        require(std::equal(gold.pops.begin(),gold.pops.end(),popped.begin()+lane*stride),"Native/device expansion order differs");
        require(u32(observed.pathSize)==gold.path.size() && std::equal(gold.path.rbegin(),gold.path.rend(),reverse.begin()+lane*stride),"Different winning path");
        audit.requests+=observed.requests;
    }
    return audit;
}
static std::vector<u32> mappedBoards(const ReferenceGraph& g,const Game& game,const std::vector<u32>& map){
    const u32 cells=g.width*g.height,ow=game.l.OBJ_WORDS,nw=g.words/cells;
    require(game.l.CELL_CAP==cells && g.words==cells*nw,"Board shape mismatch");
    std::vector<u32> result(size_t(g.count)*cells*ow);
    for(u32 n=0;n<g.count;n++)for(u32 tile=0;tile<cells;tile++)for(u32 w=0;w<nw;w++){
        u32 value=g.boards[size_t(n)*g.words+tile*nw+w];
        for(u32 bit=0;value && bit<32;bit++,value>>=1)if(value&1){
            const u32 id=w*32+bit;require(id<map.size() && map[id]<game.g[4],"Unmapped active object "+std::to_string(id));
            const u32 to=map[id];result[(size_t(n)*cells+tile)*ow+to/32]|=1u<<(to%32);
        }
    }
    return result;
}
struct WorkItem {u32 parent,action;};
__global__ void prepareTurns(Layout l,u32* states,const u32* base,const u32* boards,const WorkItem* work,u32 count){
    const u32 i=blockIdx.x,t=threadIdx.x;if(i>=count)return;
    const u32 os=l.CELL_CAP*l.OBJ_WORDS,ms=l.CELL_CAP*l.MOV_WORDS;
    u32* s=states+size_t(i)*l.STATE_WORDS;
    for(u32 j=t;j<128;j+=32)s[j]=0;
    __syncwarp();
    if(t==0){s[8]=base[8];s[71]=base[71];s[70]=base[70];s[6]=base[6];s[7]=base[7];}
    for(u32 j=t;j<256;j+=32)s[128+j]=base[128+j];
    for(u32 j=t;j<os;j+=32){s[l.BOARD+j]=boards[size_t(work[i].parent)*os+j];s[l.RESTART_BOARD+j]=boards[j];}
    for(u32 j=t;j<ms;j+=32)s[l.MOVEMENTS+j]=0;
}
__global__ void gatherFlags(Layout l,const u32* states,u32* flags,u32 count){
    const u32 i=blockDim.x*blockIdx.x+threadIdx.x;if(i>=count)return;const u32* s=states+size_t(i)*l.STATE_WORDS;
    flags[i]=(s[4]?1:0)|(s[5]?2:0);
}
__global__ void gatherBoards(Layout l,const u32* states,u32* boards,u32 count){
    const u32 i=blockIdx.x,tid=threadIdx.x,os=l.CELL_CAP*l.OBJ_WORDS;if(i>=count)return;
    for(u32 j=tid;j<os;j+=32)boards[size_t(i)*os+j]=states[size_t(i)*l.STATE_WORDS+l.BOARD+j];
}
struct TurnResult {double wall,compute;u32 turns,ticks;std::vector<int> edges;};
static TurnResult turnWork(const ReferenceGraph& g,const Game& game,Gpu& gpu,const std::vector<u32>& boards,
    const DevMem<u32>& deviceBoards,const DevMem<u32>& base,const std::vector<WorkItem>& items){
    const u32 os=game.l.CELL_CAP*game.l.OBJ_WORDS;
    std::unordered_map<std::string,u32> index;
    auto key=[&](const u32* p){return std::string(reinterpret_cast<const char*>(p),os*4);};
    for(u32 n=0;n<g.count;n++)require(index.emplace(key(boards.data()+size_t(n)*os),n).second,"Canonical state merge");
    DevMem<WorkItem> work(gpu.n);DevMem<u32> flags(gpu.n),output(size_t(gpu.n)*os);
    const auto began=Clock::now();const double before=gpu.compute;u32 ticks=0;
    std::vector<int> edges(g.count*5,-1);
    for(size_t start=0;start<items.size();start+=gpu.n){
        const u32 n=std::min<size_t>(gpu.n,items.size()-start);
        upload(work,std::vector<WorkItem>(items.begin()+start,items.begin()+start+n));
        prepareTurns<<<n,32>>>(game.l,gpu.s.p,base.p,deviceBoards.p,work.p,n);ck(cudaGetLastError());
        std::vector<u32> op(n);for(u32 j=0;j<n;j++)op[j]=items[start+j].action;
        u32 epoch=1;std::vector<u32> result;
        for(;;){
            gpu.operation(op,epoch++,2048,100000);
            gatherFlags<<<(n+31)/32,32>>>(game.l,gpu.s.p,flags.p,n);ck(cudaGetLastError());result=get(flags,n);
            bool more=false;for(u32 j=0;j<n;j++){bool pending=result[j]==1;op[j]=pending?5:UINT32_MAX;more|=pending;ticks+=pending;}
            if(!more)break;require(epoch<10000,"Turn did not settle");
        }
        gatherBoards<<<n,32>>>(game.l,gpu.s.p,output.p,n);ck(cudaGetLastError());auto after=get(output,size_t(n)*os);
        for(u32 j=0;j<n;j++){
            const auto task=items[start+j];const size_t at=task.parent*5+task.action;int dest=-2;
            if(!(result[j]&2)){
                const auto it=index.find(key(after.data()+size_t(j)*os));
                require(it!=index.end(),"Device successor absent from native union parent "+std::to_string(task.parent)+" action "+std::to_string(task.action)+" expected "+std::to_string(g.edges[at]));
                dest=it->second==task.parent?-3:int(it->second);
            }
            const int expected=g.edges[at]==int(task.parent)?-3:g.edges[at];
            require(dest==expected,"Device edge differs parent "+std::to_string(task.parent)+" action "+std::to_string(task.action)+" expected "+std::to_string(expected)+" got "+std::to_string(dest));
            edges[at]=dest;
        }
    }
    return {elapsed(began),gpu.compute-before,u32(items.size()),ticks,std::move(edges)};
}
int main(int argc,char** argv){
    try{
        require(argc==3,"graph-device manifest.json results.json");
        const auto manifest=puzzlescript::json::parse(read(argv[1]));Device device(0);J::Array rows;
        for(const auto& family:at(manifest,"families").asArray()){
            Game game(puzzlescript::json::parse(read(at(family,"ir").asString())));auto map=words(at(family,"map"));
            const u32 n=std::max(1u,std::min(128u,u32(128ull*1024*1024/(uint64_t(game.l.STATE_WORDS)*4+1024))));Gpu gpu(game,n);
            DevMem<u32> base(game.l.STATE_WORDS);upload(base,game.initial);
            DevMem<u32> full(game.l.OBJ_WORDS);upload(full,words(at(family,"full")));
            for(const auto& c:at(family,"cases").asArray()){
                std::cout<<"family "<<num(family,"id",0)<<" case "<<num(c,"index",0)<<std::endl;
                auto g=readGraph(at(c,"graph").asString());
                const auto board=mappedBoards(g,game,map);DevMem<u32> table(board.size());upload(table,board);
                require(game.l.CELL_CAP<=512,"Greedy rank board capacity");
                DevMem<int> ranks(g.count);
                misGreedyRanks<<<g.count,32>>>(gpu.g.p,table.p,full.p,g.count,ranks.p);ck(cudaGetLastError());
                const auto computed=get(ranks,ranks.n);u32 rankChecks=0,rankErrors=0;
                for(u32 i=0;i<g.count;i++)if(g.scores[2*i]>=0){
                    rankChecks++;
                    if(g.scores[2*i]!=computed[i]){
                        if(rankErrors==0)std::cerr<<"greedy rank state "<<i<<" expected "<<g.scores[2*i]<<" got "<<computed[i]<<std::endl;
                        rankErrors++;
                    }
                }
                if(!rankErrors)for(u32 i=0;i<g.count;i++)g.scores[2*i]=computed[i];
                const auto trace=compareFrontiers(g,g.edges);
                std::vector<WorkItem> shared,separate;
                for(size_t i=0;i<trace.masks.size();i++)if(trace.masks[i])shared.push_back({u32(i/5),u32(i%5)});
                for(u32 lane=0;lane<2;lane++)for(size_t i=0;i<trace.masks.size();i++)if(trace.masks[i]&(1u<<lane))separate.push_back({u32(i/5),u32(i%5)});
                const bool physical=at(c,"physical").asBool();TurnResult a{},b{};
                if(physical){
                    require(rankErrors==0,"Native and device greedy heuristic differ");
                    if(num(c,"index",0)%2==0){a=turnWork(g,game,gpu,board,table,base,separate);b=turnWork(g,game,gpu,board,table,base,shared);}
                    else{b=turnWork(g,game,gpu,board,table,base,shared);a=turnWork(g,game,gpu,board,table,base,separate);}
                    compareFrontiers(g,b.edges);
                }
                rows.emplace_back(J::Object{{"family",ji(num(family,"id",0))},{"index",ji(num(c,"index",0))},{"logical_edges",ji(trace.requests)},{"lane_distinct",ji(separate.size())},{"shared_distinct",ji(shared.size())},{"physical",J(physical)},{"separate_wall_ms",J(a.wall)},{"shared_wall_ms",J(b.wall)},{"separate_cuda_ms",J(a.compute)},{"shared_cuda_ms",J(b.compute)},{"separate_turns",ji(a.turns)},{"shared_turns",ji(b.turns)},{"shared_ticks",ji(b.ticks)}});
                auto fields=rows.back().asObject();
                fields.emplace("greedy_rank_checks",ji(rankChecks));fields.emplace("greedy_rank_mismatches",ji(rankErrors));
                rows.back()=J(std::move(fields));
                std::ofstream out(argv[2]);json(out,J(rows));out<<'\n';
            }
        }
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
