# HashMap, Two Pointers & Sliding Window

## HashMap (Dictionary) Pattern
A HashMap trades O(n) extra space for O(1) average lookup, insert, and delete time. It eliminates nested O(n²) loops when checking existence, counting frequencies, or matching complements.

### Classic Applications
- **Two Sum**: Store `{value: index}` as you iterate. For each `x`, check if `target - x` is already in `seen`.
- **Grouping Anagrams**: Use sorted tuple or 26-count tuple as dictionary key.
- **Subarray Sum Equals K**: Combine Prefix Sum with a HashMap storing `{prefix_sum: count}`.

## Two Pointers Pattern
Two pointers reduce O(n²) brute-force scans to O(n) time and O(1) space on sorted arrays, palindromes, or partitioning tasks.
- **Opposite ends**: Start `left = 0`, `right = n - 1`, move inward based on comparison (e.g., Valid Palindrome, Container With Most Water, Two Sum II).
- **Fast & Slow**: Move one pointer faster to deduplicate in-place or detect cycles in linked lists (Floyd's algorithm).

## Sliding Window Pattern
Use Sliding Window for contiguous subarray or substring problems (e.g., max sum of size k, longest substring without repeating characters).
- **Fixed window**: Add `nums[r]` and subtract `nums[r - k]` as `r` advances.
- **Variable window**: Expand `right` to include elements; shrink `left` inside a `while` loop whenever the window constraint is violated. Each element enters and leaves the window at most once → O(n) total time.
