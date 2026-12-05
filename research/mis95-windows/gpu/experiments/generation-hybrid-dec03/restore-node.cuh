__device__ void restore_node(Layout l,u32* s,const u32* node,const u32* root) {
 for (u32 i=0;i<128;i++) s[i]=0;
 s[4]=node[0];s[5]=node[1];s[8]=node[2];s[71]=node[3];s[70]=node[4];s[6]=node[5];s[7]=node[6];
 for(u32 i=0;i<256;i++)s[128+i]=(root[8+i/4]>>((i%4)*8))&255u;
 const u32 os=l.CELL_CAP*l.OBJ_WORDS,ms=l.CELL_CAP*l.MOV_WORDS;
 for(u32 i=0;i<os;i++){s[l.BOARD+i]=node[8+i];s[l.RESTART_BOARD+i]=root[72+os+ms+i];}
 for(u32 i=0;i<ms;i++)s[l.MOVEMENTS+i]=0;
}
