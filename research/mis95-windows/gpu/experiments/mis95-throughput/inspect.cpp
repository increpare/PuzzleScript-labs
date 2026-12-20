#include "mis_wasm.cpp"
#include <iostream>
#include <fstream>
#include <set>
int main(int argc,char** argv){
 for(int i=1;i<argc;i++){
    std::ifstream src(argv[i]);std::string code((std::istreambuf_iterator<char>(src)),{});
    if(!misw_compile(code.data(),int(code.size()))){std::cerr<<misw_error();return 1;}
    auto& g=*gGame->impl.information;
    std::cout<<argv[i]<<" "<<g.wordCount<<" "<<g.movementWordCount<<" layers "<<g.layerCount<<" aggregate "<<g.playerMaskAggregate<<" loops "<<g.loopPoint.entries.size()<<" ";
    std::set<std::string> details;
    int dyn=0,coupled=0,n=0;
    for(auto list:{&g.rules,&g.lateRules})for(auto& grp:*list)for(auto&r:grp){
        n++;
        if(!r.aggregateBindings.empty())details.insert("aggregate");
        if(!r.propertyBindings.empty())details.insert("properties");
        for(auto& c:r.commands)details.insert(c.name);
        for(auto&row:r.patterns)for(auto& p:row){
           if(!p.layerCoupledMovementMasks.empty())coupled++;
           if(p.replacement && p.replacement->dynamic){
             auto& d=*p.replacement->dynamic;
             dyn++;
             if(d.layerCoupledMovementReplacements.size())details.insert("coupled");
             if(d.inferredPropertyBindings.size())details.insert("binding");
             if(d.inferredPropertySources.size())details.insert("source");
             if(d.inferredAggregateBindings.size())details.insert("inferred");
           }
        }
    }
    std::cout<<n<<" rules dyn "<<dyn<<" coupled "<<coupled<<" ";
    for(auto&d:details)std::cout<<d<<",";
    std::cout<<"\n";
 }
}
