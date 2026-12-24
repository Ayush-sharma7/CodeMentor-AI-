# Trees and Graphs Guide

## Binary Trees & BSTs
A tree is an acyclic connected graph. Recursive DFS is the cleanest way to traverse trees:
- **Preorder** (Root, Left, Right): copying/serializing trees.
- **Inorder** (Left, Root, Right): yields sorted order in a Binary Search Tree (BST).
- **Postorder** (Left, Right, Root): deleting nodes, computing heights/subtrees.
- **Level-order (BFS)**: uses a `deque` queue to process one depth level per iteration.

### Common Tree Mistakes
- Forgetting the base case `if not root: return ...` causes `AttributeError: 'NoneType' object has no attribute 'left'`.
- Checking only immediate children for BST validity instead of passing `(low, high)` bounds down the recursion.

## Graphs
Represent graphs with an **adjacency list** (`defaultdict(list)`) for sparse graphs (O(V + E) space).

### Core Graph Algorithms
- **BFS (Shortest Path in Unweighted Graph)**: Queue + `visited` set. Mark nodes visited **when pushing to the queue**, not when popping, to avoid duplicate work.
- **DFS (Connected Components & Cycles)**: Recursive or explicit stack + `visited` set. For directed cycle detection, use 3 states: unvisited, visiting (in recursion stack), visited.
- **Topological Sort (Kahn's Algorithm)**: In-degree array + queue for DAG dependency ordering.
- **Dijkstra's Algorithm**: Min-heap (`heapq`) for shortest path with non-negative edge weights in O((V + E) log V).
