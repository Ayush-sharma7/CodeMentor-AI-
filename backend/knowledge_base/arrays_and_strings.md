# Arrays and Strings Mastery Guide

## Arrays Fundamentals
Arrays store elements in contiguous memory, enabling O(1) random access by index. Searching an unsorted array takes O(n), while binary search on a sorted array takes O(log n).

### Common Array Pitfalls
- **Off-by-one errors**: Looping with `range(len(arr) + 1)` or using `<=` instead of `<` causes `IndexError: list index out of range`.
- **Binary Search mid overflow / infinite loop**: Always compute `mid = left + (right - left) // 2` and update `left = mid + 1` or `right = mid - 1` when using `while left <= right`.
- **Mutating while iterating**: Deleting items from a list while iterating forward skips elements. Iterate backwards or build a new list.
- **Prefix Sum pattern**: Precompute `prefix[i]` so any subarray sum `[l, r]` is computed in O(1) as `prefix[r+1] - prefix[l]`.

## Strings Fundamentals
In Python and JavaScript, strings are **immutable**. Repeated concatenation inside a loop (`res += ch`) creates a new string every iteration and degrades to O(n²).

### Best Practices for Strings
- Collect characters in a list and call `"".join(parts)` at the end for O(n) time.
- Normalize case and filter non-alphanumeric characters when checking palindromes.
- Use frequency maps (size 26 array or dictionary) for anagram detection in O(n) time and O(1) / O(k) space.
