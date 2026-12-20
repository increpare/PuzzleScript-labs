#ifdef MIS_VERIFY_TURNS
        auto oracle=*edge.child;
#endif
        edge.stepResult=puzzlescript::indexedTurn(*edge.child,input,solverStepOptions);
#ifdef MIS_VERIFY_TURNS
        const auto ref=puzzlescript::turn(oracle,input,solverStepOptions);
        const auto& got=*edge.child;
        if(ref.won!=edge.stepResult.won || ref.changed!=edge.stepResult.changed ||
           ref.restarted!=edge.stepResult.restarted || oracle.meta.pendingAgain!=got.meta.pendingAgain ||
           oracle.levelState.board.objects!=got.levelState.board.objects ||
           oracle.levelState.rng.i!=got.levelState.rng.i || oracle.levelState.rng.j!=got.levelState.rng.j ||
           oracle.levelState.rng.s!=got.levelState.rng.s) {
            std::cerr<<"Mismatch indexed "<<width<<"x"<<height<<" input "<<input<<" depth "<<parentDepth<<std::endl;
            std::abort();
        }
#endif
