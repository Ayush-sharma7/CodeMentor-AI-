# Time & Space Complexity Optimization Guide

## Big-O Complexity Ladder (Fastest → Slowest)
- **O(1)**: HashMap lookup, array index access, arithmetic formulas.
- **O(log n)**: Binary search, balanced BST operations, heap push/pop.
- **O(n)**: Single pass, two pointers, sliding window, prefix sum.
- **O(n log n)**: Efficient sorting (Timsort / Merge Sort / Quick Sort average).
- **O(n²)**: Nested loops over the same array, bubble/selection/insertion sort.
- **O(2ⁿ)**: Unmemoized branching recursion (Fibonacci, naive subsets).

## High-Impact Optimization Techniques
- **Replace nested membership checks (`x in list`) with a `set`**: Turns O(n²) into O(n) immediately.
- **Replace repeated linear scans with a HashMap**: Avoids inner loops searching for complements or counts.
- **Precompute Prefix Sums or Running Min/Max**: Eliminates recalculating subarray aggregates.
- **Memoize overlapping recursive calls**: Cuts O(2ⁿ) down to O(n) or O(n·k).
- **Use `collections.deque` for queues**: Avoids O(n) `list.pop(0)`.
- **Use `"".join(parts)` instead of string `+=` in loops**: Prevents O(n²) string reallocation.
- **Early exit / pruning**: Return as soon as the target or invalid condition is detected.
