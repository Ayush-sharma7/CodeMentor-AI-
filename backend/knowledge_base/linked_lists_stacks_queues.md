# Linked Lists, Stacks & Queues

## Linked Lists
Linked Lists consist of nodes pointing to `next` (and `prev` in doubly linked lists). Insertions/deletions at a known node are O(1), while random access is O(n).

### Essential Linked List Tricks
- **Dummy Head Node**: Simplifies edge cases when inserting/deleting the head node.
- **Reversing a Linked List**: Track `prev = None`, `curr = head`. Save `nxt = curr.next`, flip `curr.next = prev`, advance `prev = curr`, `curr = nxt`.
- **Common Bugs**: Losing `curr.next` before rewiring pointers, or dereferencing `node.next` when `node` is `None` (`AttributeError`). Always guard `while curr and curr.next:`.

## Stack (LIFO)
Last-In, First-Out structure implemented with a Python list (`append` / `pop` in O(1)).
- **Valid Parentheses**: Push opening brackets; on closing bracket check stack is non-empty and top matches.
- **Monotonic Stack**: Keeps elements strictly increasing/decreasing to solve Next Greater Element, Daily Temperatures, and Largest Rectangle in Histogram in O(n).

## Queue (FIFO) & Deque
First-In, First-Out structure. Always use `collections.deque` in Python (`popleft()` is O(1)). Using `list.pop(0)` is O(n) and causes TLE on BFS problems.
