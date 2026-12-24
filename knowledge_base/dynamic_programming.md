# Dynamic Programming (DP) Playbook

Dynamic Programming solves problems with **overlapping subproblems** and **optimal substructure** by caching intermediate results instead of recomputing them exponentially.

## The 4-Step DP Framework
1. **Define State**: What does `dp[i]` (or `dp[i][j]`) represent in plain English?
2. **Identify Recurrence Relation**: How do you compute `dp[i]` from smaller states?
3. **Set Base Cases**: Smallest valid inputs (e.g., `dp[0] = 0`, `dp[1] = 1`).
4. **Determine Iteration Order & Space Optimization**: If `dp[i]` only depends on `dp[i-1]` and `dp[i-2]`, collapse the array into two variables for O(1) space.

## Common DP Patterns
- **1D Linear DP**: Climbing Stairs, House Robber, Decode Ways.
- **Knapsack / Choice DP**: Coin Change (minimum coins or number of ways), Subset Sum.
- **Grid DP**: Unique Paths, Minimum Path Sum.
- **String / 2D DP**: Longest Common Subsequence (LCS), Edit Distance.

## Common DP Bugs
- Initializing `dp` with `0` instead of `float('inf')` on minimization problems (like Coin Change).
- Exponential recursion without memoization (`@lru_cache` or `memo` dict) leading to Time Limit Exceeded (TLE).
- Python list aliasing bug: `[[0]*cols]*rows` shares the same inner list! Always use `[[0]*cols for _ in range(rows)]`.
