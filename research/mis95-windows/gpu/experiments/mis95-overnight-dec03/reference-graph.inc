// Diagnostic oracle for the two supplemental native search lanes.
struct TraceGraphNode {
    int32_t heuristic[2] = {-1,-1};
    int32_t next[5] = {-1,-1,-1,-1,-1};
    std::vector<uint32_t> board;
};
struct TraceGraphLane {
    uint32_t cap=0, weight=0, solved=0, expanded=0;
    std::vector<uint32_t> path, pops, actions;
};
struct TraceGraph {
    int active=0;
    bool valid=true;
    uint32_t width=0, height=0;
    std::unordered_map<std::string,uint32_t> ids;
    std::vector<TraceGraphNode> nodes;
    TraceGraphLane lanes[2];

    uint32_t id(const MaskVector& board) {
        std::string key(reinterpret_cast<const char*>(board.data()),board.size()*sizeof(MaskWord));
        const auto [it,inserted]=ids.emplace(std::move(key),static_cast<uint32_t>(nodes.size()));
        if(inserted){
            TraceGraphNode n;
            n.board.assign(board.begin(),board.end());
            nodes.push_back(std::move(n));
        }
        return it->second;
    }
    void edge(uint32_t from, ps_input input, int32_t to){
        const unsigned a=static_cast<unsigned>(input);
        if(a>=5 || from>=nodes.size()){valid=false;return;}
        int32_t& previous=nodes[from].next[a];
        if(previous!=-1 && previous!=to)valid=false;
        previous=to;
    }
};
thread_local std::unique_ptr<TraceGraph> graphTrace;
thread_local unsigned graphTraceNumber=0;
extern "C" void traceGraphBegin(const Game* game){
    graphTrace.reset();
    if(std::getenv("MIS95_GRAPH_PREFIX") && supportedTurns(*game))graphTrace=std::make_unique<TraceGraph>();
}
extern "C" void traceGraphLane(int lane){
    if(graphTrace)graphTrace->active=lane;
}
extern "C" void traceGraphResult(int index,bool solved,int64_t expanded,const ps_input* path,size_t size){
    if(!graphTrace)return;
    auto& lane=graphTrace->lanes[index];lane.solved=solved;lane.expanded=static_cast<uint32_t>(expanded);
    for(size_t i=0;i<size;i++)lane.path.push_back(static_cast<uint32_t>(path[i]));
}
extern "C" void traceGraphWrite(){
    if(!graphTrace)return;
    auto& graph=*graphTrace;
    std::ofstream out(std::string(std::getenv("MIS95_GRAPH_PREFIX"))+"-"+std::to_string(graphTraceNumber++)+".bin",std::ios::binary);
    auto word=[&](uint32_t x){out.write(reinterpret_cast<const char*>(&x),4);};
    word(0x3147534d);word(1);word(graph.valid);word(graph.width);word(graph.height);word(uint32_t(graph.nodes.size()));
    word(graph.nodes.empty()?0:uint32_t(graph.nodes.front().board.size()));
    for(auto& lane:graph.lanes){
        word(lane.cap);word(lane.weight);word(lane.solved);word(lane.expanded);
        for(auto* seq:{&lane.actions,&lane.path,&lane.pops}){word(uint32_t(seq->size()));for(auto v:*seq)word(v);}
    }
    for(auto& node:graph.nodes){
        for(auto h:node.heuristic)word(uint32_t(h));
        for(auto id:node.next)word(uint32_t(id));
        for(auto v:node.board)word(v);
    }
    graphTrace.reset();
}
