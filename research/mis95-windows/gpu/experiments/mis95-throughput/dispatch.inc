    if (compactNodeStorage && !compactTurnOracle && !sourceSession.meta.pendingAgain
        && !sourceSession.meta.textMode && !sourceSession.meta.titleScreen && !sourceSession.meta.winning) {
        ScopedTimer timer(result.timing.stepNs);
        if (mis_turn::machine.tryStep(game,width,height,parentState,input,edge.compactTurn)) {
            edge.stepResult=edge.compactTurn.stepResult;
#ifdef MIS_VERIFY_TURNS
            if(lazyParent) materializePersistentLevelStateIntoFullState(parentState,sourceSession,*lazyParent);
            const auto& parentSession=lazyParent?*lazyParent:sourceSession;
            prepareSolverChildFullStateFromParent(childScratch,parentSession,trimSolverMeta,copyRestartSnapshot);
            const auto reference=puzzlescript::turn(childScratch,input,solverStepOptions);
            const auto& expect=reference.changed ? childScratch.levelState.board.objects : parentState.board.objects;
            const auto& got=edge.stepResult.changed ? edge.compactTurn.state.board.objects : parentState.board.objects;
            if(reference.won!=edge.stepResult.won || reference.restarted ||
               (!reference.won && (expect!=got || childScratch.meta.pendingAgain ||
                childScratch.levelState.rng.s!=parentState.rng.s ||
                childScratch.levelState.rng.i!=parentState.rng.i || childScratch.levelState.rng.j!=parentState.rng.j))) {
                std::cerr<<"Mismatch w="<<width<<" h="<<height<<" input="<<input<<" depth="<<parentDepth
                         <<" won="<<reference.won<<"/"<<edge.stepResult.won<<"\n";
                for(size_t i=0;i<expect.size();++i)
                    if(i>=got.size() || expect[i]!=got[i])std::cerr<<i<<": "<<parentState.board.objects[i]<<" -> "<<expect[i]<<" / "<<(i<got.size()?got[i]:-1)<<"\n";
                std::abort();
            }
            static thread_local uint64_t checked=0;
            if(++checked==1 || checked%100000==0)std::cerr<<"checked "<<checked<<"\n";
#endif
            return edge;
        }
    }
    if(lazyParent) materializePersistentLevelStateIntoFullState(parentState,sourceSession,*lazyParent);
    const auto& parentSession=lazyParent?*lazyParent:sourceSession;
