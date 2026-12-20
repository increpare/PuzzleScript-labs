#pragma once
#include "runtime/core.hpp"

// Fully resolved bit tests for one pattern cell. The 32-bit runtime stores
// object masks and movement masks with different strides. Widen independently
// and zero-extend each lane, including the direction field crossing bit 31.
namespace mis_rules {
using Word=uint64_t;
inline Word load(const puzzlescript::MaskWord* ptr,unsigned stride) {
    return uint32_t(ptr[0]) | (stride>1 ? Word(uint32_t(ptr[1]))<<32 : 0);
}
struct Masks {
    const puzzlescript::Game& game;
    Word read(puzzlescript::MaskOffset off,unsigned width) const {
        return off==puzzlescript::kNullMaskOffset?0:load(game.maskArena.data()+off,width);
    }
    Word obj(puzzlescript::MaskOffset off) const {return read(off,game.wordCount);}
    Word motion(puzzlescript::MaskOffset off) const {return read(off,game.movementWordCount);}
};
struct Layer {
    Word objects,any,need,forbid,clear,set;
    bool matches(Word obj,Word move) const {
        return (obj&objects) && (!any||(move&any)) && (move&need)==need && !(move&forbid);
    }
};
struct Compound {
    std::vector<Word> objects,motions;
    std::vector<std::vector<Layer>> coupled;
    std::vector<Layer> replace;
    bool matches(Word obj,Word move) const {
        for(auto mask:objects)if(!(mask&obj))return false;
        for(auto mask:motions)if(!(mask&move))return false;
        for(const auto& term:coupled){
            bool found=false;
            for(const auto& layer:term)if(layer.matches(obj,move)){found=true;break;}
            if(!found)return false;
        }
        return true;
    }
};
struct Predicate {
    Word need=0,forbid=0,any=0,moving=0,still=0,anyMotion=0;
    std::unique_ptr<Compound> extra;
    Compound& more(){if(!extra)extra=std::make_unique<Compound>();return *extra;}
    bool matches(Word obj,Word motion) const {
        return (obj&need)==need && !(obj&forbid) && (!any||(obj&any))
            && (motion&moving)==moving && !(motion&still)
            && (!anyMotion||(motion&anyMotion)) && (!extra||extra->matches(obj,motion));
    }
    bool layers(Masks m,const puzzlescript::LayerCoupledMovementReplacement& term,bool write){
        if(write && term.replacementAggregateName)return false;
        auto& dst=write?more().replace:more().coupled.emplace_back();
        for(const auto& l:term.layers){
            if(l.layerIndex<0||l.layerIndex>=12)return false;
            const int shift=l.layerIndex*5;
            const Word field=Word(31)<<shift;
            dst.push_back({m.obj(l.objectMask),m.motion(l.movementsAny)&field,
                m.motion(l.movementsPresent)&field,m.motion(l.movementsMissing)&field,
                field,term.hasReplacementMovementMask?Word(term.replacementMovementMask&31)<<shift:0});
        }
        return true;
    }
    bool compile(Masks m,const puzzlescript::Pattern& p) {
        if(p.kind!=puzzlescript::Pattern::Kind::CellPattern)return false;
        if(p.hasObjectsPresent)need=m.obj(p.objectsPresent);
        if(p.hasObjectsMissing)forbid=m.obj(p.objectsMissing);
        if(p.hasMovementsPresent)moving=m.motion(p.movementsPresent);
        if(p.hasMovementsMissing)still=m.motion(p.movementsMissing);
        for(unsigned j=0;j<p.anyObjectsCount;++j){
            Word mask=m.obj(m.game.anyObjectOffsets[p.anyObjectsFirst+j]);
            if(!mask)return false;
            if(!j)any=mask;else more().objects.push_back(mask);
        }
        for(unsigned j=0;j<p.anyMovementsCount;++j){
            Word mask=m.motion(m.game.anyMovementOffsets[p.anyMovementsFirst+j]);
            if(!mask)return false;
            if(!j)anyMotion=mask;else more().motions.push_back(mask);
        }
        for(const auto& term:p.layerCoupledMovementMasks)if(!layers(m,term,false))return false;
        return true;
    }
};
} // namespace mis_rules
