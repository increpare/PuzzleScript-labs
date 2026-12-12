__device__ void store_node(u32* node,const u32* full,u32 stride,u32 words) {
 if (stride==words) { copy_key_warp(node,full,words); return; }
 for (u32 j=threadIdx.x;j<stride;j+=32) node[j]=full[j<8?j:j+64];
 __syncwarp();
}
__device__ bool matches_node(const u32* node,const u32* full,u32 stride,u32 words) {
 if (stride==words) return equal_key_warp(node,full,words);
 bool same=true;
 for (u32 j=threadIdx.x;j<stride;j+=32) same &= node[j]==full[j<8?j:j+64];
 return __all_sync(0xffffffffu,same);
}
