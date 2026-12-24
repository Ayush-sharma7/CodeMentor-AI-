# Common Programming Bugs & Debugging Checklist

## Frequent Beginner Errors
1. **ZeroDivisionError**: Dividing by `n` or `len(arr)` when the input might be empty or zero. Always guard `if n == 0:`.
2. **IndexError / Off-by-One**: Accessing `arr[i + 1]` on the last index, or looping to `len(arr) + 1`.
3. **RecursionError (Infinite Recursion)**: Missing or unreachable base case, or recursive call not shrinking the problem size toward the base case.
4. **Mutable Default Arguments (Python)**: `def f(items=[]):` reuses the same list across calls. Use `def f(items=None):` and initialize `if items is None: items = []`.
5. **TypeError**: Mixing strings and integers (`"Age: " + 20`) or calling `len()` on an integer or `None`.
6. **KeyError**: Indexing a dict key that may not exist. Use `d.get(key, default)` or `collections.Counter`.
7. **Assignment vs Equality**: Using `=` instead of `==` inside conditions.
8. **Silent Logic Bugs**: Wrong return indentation inside a `for` loop (returns on the very first iteration!).

## Systematic Debugging Method
1. Reproduce with the smallest failing input.
2. Check boundary cases: empty input, single element, duplicates, negative numbers, max value.
3. Trace variable values step-by-step on paper or with targeted print statements.
4. Verify loop invariants and function return types.
