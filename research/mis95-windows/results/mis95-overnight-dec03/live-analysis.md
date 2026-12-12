# Standalone MIS95 generation measurements

Measurements on the RTX 4080 SUPER and Ryzen 7 7800X3D. A group uses the same game, base boards, random seeds, thresholds and time budget in every arm. Tables include only complete groups. A miss contributes the full time budget to the mean time to the fourth qualifying board.

## Pilot

12 completed arms, 3 matched groups. Phase complete.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| cpu9 | 1581 | 3/3 | 0.562 | 1.204 | 2742 | 0 |
| loan | 576 | 3/3 | 0.847 | 2.004 | 3647 | 24 |
| warp | 647 | 3/3 | 0.795 | 2.222 | 4485 | 24 |
| splitWarp | 1184 | 3/3 | 0.807 | 1.674 | 4329 | 24 |

Distinct qualifying boards by game.

| Game | cpu9 | loan | warp | splitWarp |
|---|---:|---:|---:|---:|
| Cake Monsters | 31 | 282 | 332 | 271 |
| Castle Mouse | 1505 | 290 | 309 | 898 |
| Cucumber Surprise | 45 | 4 | 6 | 15 |

## Screen

180 completed arms, 36 matched groups. Phase complete.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| cpu9 | 19028 | 47/54 | 1.52 | 2.054 | 40748 | 0 |
| loan | 18388 | 49/54 | 1.681 | 2.362 | 59943 | 288 |
| warp | 19797 | 49/54 | 1.561 | 2.167 | 65391 | 281 |
| splitWarp | 22329 | 51/54 | 1.381 | 2.004 | 65336 | 280 |
| wideWarp | 20935 | 50/54 | 1.301 | 2.203 | 65400 | 285 |

Distinct qualifying boards by game.

| Game | cpu9 | loan | warp | splitWarp | wideWarp |
|---|---:|---:|---:|---:|---:|
| Cake Monsters | 685 | 2963 | 3464 | 3066 | 3213 |
| Pushy-V Pully-H | 1081 | 8618 | 9068 | 6403 | 8855 |
| Castle Mouse | 9206 | 2748 | 2808 | 6601 | 5106 |
| Bicycle-Kick Football | 913 | 305 | 342 | 383 | 403 |
| Smother | 5236 | 2701 | 3081 | 4223 | 2292 |
| Cucumber Surprise | 1907 | 1053 | 1034 | 1653 | 1066 |

## Confirm

18 completed arms, 6 matched groups. Phase in progress.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| cpu9 | 12904 | 9/9 | 0.99 | 2.094 | 20530 | 0 |
| loan | 6701 | 9/9 | 0.664 | 1.396 | 28095 | 48 |
| selected | 11737 | 9/9 | 0.821 | 1.377 | 30946 | 48 |

Distinct qualifying boards by game.

| Game | cpu9 | loan | selected |
|---|---:|---:|---:|
| Cake Monsters | 1010 | 2109 | 2329 |
| Castle Mouse | 11402 | 4068 | 8815 |
| Cucumber Surprise | 492 | 524 | 593 |

## Bulk

0 completed arms, 0 matched groups. Phase in progress.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|

## GreedyPilot

18 completed arms, 6 matched groups. Phase complete.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| splitWarp | 5898 | 12/12 | 0.783 | 1.557 | 14691 | 48 |
| greedyAlways | 5063 | 12/12 | 0.986 | 1.57 | 12925 | 48 |
| greedyPressure | 5758 | 12/12 | 0.845 | 1.592 | 14713 | 48 |

Distinct qualifying boards by game.

| Game | splitWarp | greedyAlways | greedyPressure |
|---|---:|---:|---:|
| Cake Monsters | 1126 | 622 | 1115 |
| Pushy-V Pully-H | 616 | 752 | 654 |
| Castle Mouse | 2855 | 2437 | 2809 |
| Bicycle-Kick Football | 60 | 55 | 55 |
| Smother | 632 | 598 | 584 |
| Cucumber Surprise | 609 | 599 | 541 |

## GreedyConfirm

0 completed arms, 0 matched groups. Phase in progress.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|

## RoutingPilot

46 completed arms, 6 matched groups. Phase in progress.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| cpu9 | 1402 | 10/12 | 2.029 | 3.006 | 5003 | 0 |
| splitWarp | 2379 | 10/12 | 2.124 | 2.899 | 10821 | 48 |
| localWarp | 2594 | 11/12 | 1.902 | 2.947 | 10744 | 48 |
| inline32 | 2222 | 10/12 | 2.235 | 2.835 | 10734 | 48 |
| inline128 | 2332 | 10/12 | 1.537 | 3.007 | 11127 | 42 |
| route32 | 2183 | 11/12 | 2.104 | 2.905 | 10686 | 48 |
| route128 | 2393 | 10/12 | 1.882 | 3.175 | 10966 | 42 |

Distinct qualifying boards by game.

| Game | cpu9 | splitWarp | localWarp | inline32 | inline128 | route32 | route128 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Cake Monsters | 41 | 359 | 333 | 358 | 339 | 313 | 332 |
| Pushy-V Pully-H | 12 | 1031 | 1235 | 906 | 1062 | 865 | 1115 |
| Castle Mouse | 364 | 70 | 80 | 69 | 82 | 76 | 53 |
| Bicycle-Kick Football | 200 | 135 | 122 | 126 | 118 | 98 | 111 |
| Smother | 649 | 614 | 635 | 646 | 642 | 713 | 666 |
| Cucumber Surprise | 136 | 170 | 189 | 117 | 89 | 118 | 116 |

## RoutingPreflight

6 completed arms, 2 matched groups. Phase complete.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| released | 83 | 2/2 | 0.664 | 0.884 | 1337 | 16 |
| route32 | 253 | 2/2 | 0.533 | 0.664 | 3107 | 16 |
| splitWarp | 222 | 2/2 | 0.564 | 0.702 | 2626 | 16 |

Distinct qualifying boards by game.

| Game | released | route32 | splitWarp |
|---|---:|---:|---:|
| Pushy-V Pully-H | 49 | 97 | 89 |
| Cucumber Surprise | 34 | 156 | 133 |

## RoutingBulk

0 completed arms, 0 matched groups. Phase in progress.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|

## ParentsPilot

96 completed arms, 24 matched groups. Phase complete.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|
| cpu9 | 13056 | 30/36 | 2.586 | 3.237 | 34709 | 0 |
| splitWarp | 14591 | 33/36 | 1.752 | 2.489 | 52571 | 192 |
| sharedBest | 21748 | 36/36 | 1.25 | 1.779 | 60421 | 192 |
| sharedDiverse | 19535 | 35/36 | 1.157 | 1.788 | 65046 | 192 |

Distinct qualifying boards by game.

| Game | cpu9 | splitWarp | sharedBest | sharedDiverse |
|---|---:|---:|---:|---:|
| Cake Monsters | 99 | 1038 | 3095 | 2564 |
| Pushy-V Pully-H | 712 | 3678 | 5317 | 4262 |
| Castle Mouse | 2758 | 1569 | 1703 | 1652 |
| Bicycle-Kick Football | 336 | 219 | 706 | 518 |
| Smother | 3496 | 5033 | 5255 | 4968 |
| Cucumber Surprise | 5655 | 3054 | 5672 | 5571 |

## ParentsAuthored

0 completed arms, 0 matched groups. Phase in progress.

| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |
|---|---:|---:|---:|---:|---:|---:|

cpu9 uses nine cached C++ producers. loan uses the previous hybrid. warp adds cooperative GPU state transfers. splitWarp reserves four native producers. wideWarp increases the eligible GPU pool width. selected applies the configuration chosen during screening for that game and job count. The adaptive arms vary the producer count using scorer demand (idleWarp) or scorer demand and observed relative yield (yieldWarp). The latter uses candidate difficulty relative to the live base. It has no access to the benchmark thresholds.
