// Read length-prefixed UTF-8 sources on stdin. No generated game code is run.
#include <bit>
#include <climits>
#include <cstdio>
#include <iostream>
#include <set>
#include <string>
#include <fcntl.h>
#include <io.h>
#include "puzzlescript/compiler.h"
#include "puzzlescript/puzzlescript.h"
#include "runtime/c_api_internal.hpp"

using puzzlescript::Game;
using puzzlescript::MaskWord;
// This is the exact prefix up through Plan, extracted from quick-turn.hpp.
#include "measured-plan.hpp"

void survey(const Game& g) {
    std::set<std::string> flags;
    int boards=0, small=0, medium=0, minArea=INT_MAX, rules=0, width=0, rows=0;
    for(const auto& l:g.levels) if(!l.isMessage && l.width>0 && l.height>0) {
        const int area=l.width*l.height;
        ++boards;
        minArea=std::min(minArea,area);
        if(area<=256)++small;
        if(area<=512)++medium;
    }
    bool win=!g.winConditions.empty();
    // Blockers are non-exclusive. Count only features present in the compiled IR.
    if(g.wordCount!=1) flags.insert("objects");
    if(g.movementWordCount!=1 || g.layerCount>6 || g.layerCount<1) flags.insert("layers");
    if(g.rigid) flags.insert("rigid");
    if(g.playerMaskAggregate) flags.insert("player");
    if(!g.loopPoint.entries.empty()||!g.lateLoopPoint.entries.empty()) flags.insert("loop");
    if(g.specializedFullTurn || g.specializedRulegroups || g.specializedCompactTurn) flags.insert("hook");
    for(const auto& test:g.winConditions)if(test.quantifier < -1 || test.quantifier > 1)flags.insert("goal");
    for(const auto* phase:{&g.rules,&g.lateRules})for(const auto& group:*phase)for(const auto& r:group) {
        ++rules;
        rows=std::max(rows,int(r.patterns.size()));
        if(r.rigid)flags.insert("rigid");
        if(r.isRandom)flags.insert("random");
        if(!r.aggregateBindings.empty()||!r.propertyBindings.empty())flags.insert("binding");
        if(r.patterns.empty()||r.patterns.size()>2)flags.insert("rows");
        if(r.direction!=1&&r.direction!=2&&r.direction!=4&&r.direction!=8)flags.insert("direction");
        for(const auto& c:r.commands){
            if(c.name=="win")win=true;
            else if(c.name=="cancel"||c.name=="again")continue;
            else if(c.name.starts_with("sfx"))flags.insert("sound");
            else if(c.name=="message")flags.insert("message");
            else if(c.name=="checkpoint")flags.insert("checkpoint");
            else if(c.name=="restart")flags.insert("restart");
            else flags.insert("otherCommand");
        }
        for(const auto& row:r.patterns){
            width=std::max(width,int(row.size()));
            if(row.empty()||row.size()>3)flags.insert("length");
            for(const auto& p:row){
                if(p.kind!=puzzlescript::Pattern::Kind::CellPattern)flags.insert("ellipsis");
                if(p.anyObjectsCount>1 || p.anyMovementsCount>1)flags.insert("multiAny");
                if(!p.layerCoupledMovementMasks.empty())flags.insert("coupled");
                if(!p.replacement)continue;
                const auto& a=*p.replacement;
                if(a.hasRandomEntityMask || a.hasRandomDirMask)flags.insert("random");
                if(!a.dynamic)continue;
                const auto& d=*a.dynamic;
                if(!d.layerCoupledMovementReplacements.empty())flags.insert("coupled");
                if(!d.inferredAggregateBindings.empty() || !d.inferredPropertyBindings.empty()
                    || !d.inferredPropertySources.empty())flags.insert("binding");
            }
        }
    }
    // Root frequencies only affect anchor choice. Probe the rule guards on a
    // canonical one-cell shape and combine separately with real level areas.
    const MaskWord blank=0;
    const mis_turn::Plan plan(g,1,1,&blank);
    if(!plan.supported && flags.empty())flags.insert("otherGuard");
    std::cout<<"{\"ok\":true,\"canWin\":"<<int(win)<<",\"levels\":"<<boards
             <<",\"small\":"<<small<<",\"medium\":"<<medium<<",\"min\":"<<(boards?minArea:0)
             <<",\"objects\":"<<g.objectCount<<",\"layers\":"<<g.layerCount
             <<",\"rules\":"<<rules<<",\"width\":"<<width<<",\"rows\":"<<rows
             <<",\"plan\":"<<int(plan.supported)<<",\"flags\":[";
    bool first=true;
    for(const auto& f:flags){
        if(!first)std::cout<<',';
        std::cout<<'"'<<f<<'"';
        first=false;
    }
    std::cout<<"]}"<<std::endl;
}
int main(){
    _setmode(_fileno(stdin),_O_BINARY);
    uint32_t size;
    while(std::cin.read(reinterpret_cast<char*>(&size),4)){
        if(size>4*1024*1024)return 2;
        std::string source(size,' ');
        if(!std::cin.read(source.data(),size))return 3;
        ps_compile_result* result=nullptr;
        ps_game* game=nullptr;
        try {
            if(ps_compile_source(source.data(),size,&result)&&result)
                game=const_cast<ps_game*>(ps_compile_result_game(result));
            if(game && game->impl.information)survey(*game->impl.information);
            else std::cout<<"{\"ok\":false}"<<std::endl;
        }catch(...){std::cout<<"{\"ok\":false,\"exception\":true}"<<std::endl;}
        if(result)ps_free_compile_result(result);
        if(game)ps_free_game(game);
    }
}
