from __future__ import annotations

from typing import Any, Dict, List

INTERVIEW_BANK: Dict[str, List[Dict[str, Any]]] = {
    "Arrays": [
        {
            "difficulty": "Beginner",
            "question": "Given a Python list of integers, how would you find two numbers that add up to a target in O(n) time instead of O(n²)?",
            "criteria": ['Use a lookup structure for previously seen values', 'Check the complement target minus current value before inserting', 'Explain a single pass and its time and space costs'],
            "hint": "Think about storing previously seen numbers in a dictionary for O(1) complement lookups.",
            "key_points": ["dictionary", "hash", "complement", "target", "o(n)", "seen", "loop"],
            "sample_solution": "Use a HashMap `seen = {}`. For each `(i, num)`, check if `target - num` is in `seen`. If yes return `[seen[target - num], i]`; otherwise store `seen[num] = i`. Runs in O(n) time and O(n) space.",
        },
        {
            "difficulty": "Intermediate",
            "question": "Explain the difference between a Prefix Sum array and a Sliding Window. When would you choose one over the other?",
            "criteria": ['Explain how prefix sums answer range queries', 'Explain how a sliding window maintains a contiguous range', 'Compare when each approach applies, including effects of negative values'],
            "hint": "Consider whether the array can contain negative numbers.",
            "key_points": ["negative", "contiguous", "o(1)", "prefix", "window", "subarray", "sum"],
            "sample_solution": "Sliding Window shines on non-negative arrays/monotonic constraints (O(n) time, O(1) space). Prefix Sum + HashMap handles arbitrary negative numbers and arbitrary range-sum queries in O(1) after O(n) preprocessing.",
        },
    ],
    "Strings": [
        {
            "id": "strings-remove-vowels",
            "difficulty": "Beginner",
            "question": "Write a Python function that takes a string and returns a new string with all vowels removed.",
            "criteria": [
                "Visit each input character or use an equivalent filter",
                "Exclude vowels in both uppercase and lowercase",
                "Return the remaining characters as a string in their original order",
            ],
            "hint": "Consider a case-insensitive vowel check and joining the remaining characters.",
            "key_points": ["Visit each character", "Exclude vowels in either case", "Join remaining characters in order"],
            "sample_solution": "Return ''.join(c for c in s if c.lower() not in 'aeiou').",
        },
        {
            "difficulty": "Beginner",
            "question": "Why is concatenating strings with `+=` inside a loop inefficient in Python, and what is the Pythonic alternative?",
            "criteria": ['Explain Python string immutability and repeated copying', 'Describe collecting chunks and joining them once', 'Compare the time costs of repeated concatenation and join'],
            "hint": "Think about mutability and memory allocation.",
            "key_points": ["immutable", "copy", "o(n^2)", "join", "list", "o(n)"],
            "sample_solution": "Python strings are immutable, so `s += ch` allocates a brand-new string each iteration (O(n²) total). Collect chunks in a list and call `''.join(parts)` once at the end for O(n) time.",
        },
    ],
    "Searching": [
        {
            "difficulty": "Intermediate",
            "question": "In Binary Search (`while left <= right`), what causes infinite loops and how do you avoid off-by-one bugs?",
            "criteria": ['Explain the binary search interval invariant', 'Describe how midpoint updates exclude the checked element', 'Explain how shrinking bounds prevents an infinite loop'],
            "hint": "Look at how `left` and `right` are updated when `nums[mid]` does not equal `target`.",
            "key_points": ["mid + 1", "mid - 1", "left", "right", "overflow", "sorted", "invariant"],
            "sample_solution": "Always shrink past `mid`: set `left = mid + 1` and `right = mid - 1` when using `while left <= right`. Compute `mid = left + (right - left) // 2` and preserve the loop invariant that target lies inside `[left, right]`.",
        },
    ],
    "Sorting": [
        {
            "difficulty": "Intermediate",
            "question": "Compare Merge Sort and Quick Sort in terms of time complexity, space complexity, and stability.",
            "criteria": ['Compare average and worst-case time for both algorithms', 'Compare auxiliary space requirements', 'Explain stability and how the algorithms can differ'],
            "hint": "Think about worst-case pivot choices vs guaranteed O(n log n).",
            "key_points": ["o(n log n)", "worst", "o(n^2)", "stable", "space", "o(n)", "pivot"],
            "sample_solution": "Merge Sort guarantees O(n log n) time, is stable, and uses O(n) extra space. Quick Sort is in-place (O(log n) stack), usually faster in practice, not stable by default, and degrades to O(n²) with bad pivots.",
        },
    ],
    "Recursion": [
        {
            "difficulty": "Beginner",
            "question": "What are the two mandatory parts of every terminating recursive function, and what happens if one is missing?",
            "criteria": ['Identify a terminating base case', 'Explain how recursive calls progress toward the base case', 'Describe what happens when termination is missing'],
            "hint": "Think about `RecursionError` and Python's call stack.",
            "key_points": ["base case", "recursive", "shrink", "stack", "overflow", "recursionerror"],
            "sample_solution": "Every recursive function needs (1) a reachable base case that stops recursion and (2) a recursive step that strictly shrinks the input toward the base case. Missing either triggers infinite recursion (`RecursionError` / stack overflow).",
        },
    ],
    "Linked Lists": [
        {
            "difficulty": "Intermediate",
            "question": "How do you detect a cycle in a singly linked list in O(1) extra space?",
            "criteria": ['Describe advancing slow and fast pointers at different speeds', 'Explain why the pointers meet when a cycle exists', 'State constant extra space and linear time'],
            "hint": "Picture two runners moving at different speeds around a track.",
            "key_points": ["slow", "fast", "floyd", "pointer", "o(1)", "cycle", "meet"],
            "sample_solution": "Use Floyd's Tortoise and Hare algorithm: move `slow` by 1 step and `fast` by 2 steps. If a cycle exists they must meet inside it; if `fast` or `fast.next` reaches `None`, there is no cycle.",
        },
    ],
    "Stacks": [
        {
            "difficulty": "Intermediate",
            "question": "What is a Monotonic Stack and name one classic interview problem it solves in O(n) time?",
            "criteria": ['Define the monotonic ordering maintained by the stack', 'Explain when elements are popped', 'Connect the approach to a valid example and linear total time'],
            "hint": "Think about Next Greater Element or Daily Temperatures.",
            "key_points": ["increasing", "decreasing", "pop", "o(n)", "next greater", "temperature", "histogram"],
            "sample_solution": "A Monotonic Stack keeps elements strictly increasing or decreasing by popping violating elements before pushing. Each item is pushed and popped at most once -> O(n) for Next Greater Element, Daily Temperatures, or Largest Rectangle in Histogram.",
        },
    ],
    "Queues": [
        {
            "difficulty": "Beginner",
            "question": "Why should you prefer `collections.deque` over a Python `list` when implementing a Queue for BFS?",
            "criteria": ['Explain the cost of removing the first element of a list', 'Explain constant-time removal from a deque', 'Connect efficient FIFO operations to BFS'],
            "hint": "Compare the time complexity of `list.pop(0)` vs `deque.popleft()`.",
            "key_points": ["popleft", "pop(0)", "o(1)", "o(n)", "shift", "deque", "fifo"],
            "sample_solution": "Removing from the front of a Python `list` via `pop(0)` shifts every remaining element (O(n)). `collections.deque.popleft()` removes from the head in O(1), keeping BFS at O(V + E).",
        },
    ],
    "Trees": [
        {
            "difficulty": "Intermediate",
            "question": "How do you validate whether a Binary Tree is a valid Binary Search Tree (BST)?",
            "criteria": ['Explain that every node must satisfy ancestor bounds', 'Describe recursive bounds or a strictly increasing inorder traversal', 'Account for duplicates and subtree violations'],
            "hint": "Checking only immediate children (`left < root < right`) is a classic trap!",
            "key_points": ["bounds", "min", "max", "range", "inorder", "sorted", "subtree"],
            "sample_solution": "Pass `(low, high)` bounds down recursive DFS so every node strictly satisfies `low < node.val < high`, OR check that inorder traversal yields strictly increasing values.",
        },
    ],
    "Graphs": [
        {
            "difficulty": "Advanced",
            "question": "In unweighted graph BFS, why should you mark a node visited when enqueuing rather than when popping?",
            "criteria": ['Explain how marking on enqueue prevents duplicate queue entries', 'Describe the memory or work saved', 'Connect the visited set to correct BFS traversal'],
            "hint": "Think about multiple neighbors pushing the same node before it is popped.",
            "key_points": ["duplicate", "queue", "memory", "enqueue", "push", "visited", "bfs"],
            "sample_solution": "If you wait until popping to mark visited, multiple neighbors at the same level will push duplicates of the same node into the queue, blowing up time and memory on dense graphs.",
        },
    ],
    "Dynamic Programming": [
        {
            "difficulty": "Advanced",
            "question": "Explain top-down Memoization vs bottom-up Tabulation, and name the two properties a DP problem must have.",
            "criteria": ['Explain top-down recursion with memoization', 'Explain bottom-up table construction', 'Identify overlapping subproblems and optimal substructure'],
            "hint": "Think about recursion stack vs iterative loop filling a `dp` array.",
            "key_points": ["overlapping", "subproblem", "optimal substructure", "memo", "tabulation", "recursion", "cache"],
            "sample_solution": "DP applies when a problem exhibits overlapping subproblems and optimal substructure. Top-down uses recursion + caching (`@lru_cache`), computing only needed states. Bottom-up fills a table iteratively, avoiding recursion depth limits and often enabling O(1) space optimization.",
        },
    ],
}

EXTRA_QUIZ_QUESTIONS: List[Dict[str, Any]] = [
    {"id": "q-ex1", "topic": "Searching", "difficulty": "Beginner", "question": "What precondition MUST hold for Binary Search to work correctly?", "options": ["All values are positive", "The array is sorted", "The array length is even", "No duplicate numbers"], "answer_index": 1, "explanation": "Binary search discards half the search space based on ordering, so the input must be sorted."},
    {"id": "q-ex2", "topic": "Sorting", "difficulty": "Beginner", "question": "Which sorting algorithm does Python's built-in `sorted()` / `.sort()` use internally?", "options": ["Bubble Sort", "Timsort", "Selection Sort", "Radix Sort"], "answer_index": 1, "explanation": "Python uses Timsort — a stable hybrid of Merge Sort and Insertion Sort running in O(n log n) worst case."},
    {"id": "q-ex3", "topic": "Sorting", "difficulty": "Intermediate", "question": "Which sorting algorithm guarantees O(n log n) worst-case time complexity?", "options": ["Quick Sort (first pivot)", "Merge Sort", "Bubble Sort", "Insertion Sort"], "answer_index": 1, "explanation": "Merge Sort always splits evenly and merges linearly, guaranteeing O(n log n) even on adversarial inputs."},
    {"id": "q-ex4", "topic": "Recursion", "difficulty": "Beginner", "question": "Which Python error is raised when a recursive function lacks a reachable base case?", "options": ["KeyError", "RecursionError", "ValueError", "StopIteration"], "answer_index": 1, "explanation": "Python limits call-stack depth and raises `RecursionError` to prevent crashing the interpreter."},
    {"id": "q-ex5", "topic": "Recursion", "difficulty": "Intermediate", "question": "What is the time complexity of naive recursive `fib(n) = fib(n-1) + fib(n-2)`?", "options": ["O(n)", "O(n log n)", "O(2^n)", "O(log n)"], "answer_index": 2, "explanation": "Each call branches into two overlapping subproblems, producing exponential O(2^n) calls without memoization."},
    {"id": "q-ex6", "topic": "Stacks", "difficulty": "Beginner", "question": "Which Python list operations implement a Stack in O(1) amortized time?", "options": ["insert(0, x) and pop(0)", "append(x) and pop()", "sort() and reverse()", "copy() and clear()"], "answer_index": 1, "explanation": "Appending and popping at the end of a Python list run in amortized O(1) time (LIFO)."},
    {"id": "q-ex7", "topic": "Queues", "difficulty": "Intermediate", "question": "Which module provides an O(1) double-ended queue in Python's standard library?", "options": ["math", "collections.deque", "itertools", "re"], "answer_index": 1, "explanation": "`collections.deque` supports O(1) `append`, `appendleft`, `pop`, and `popleft`."},
    {"id": "q-ex8", "topic": "Linked Lists", "difficulty": "Intermediate", "question": "Why do Linked List solutions often start with a `dummy = Node(0)` head?", "options": ["To sort nodes automatically", "To eliminate edge-case bugs when inserting/deleting the head node", "To enable O(1) binary search", "To save memory"], "answer_index": 1, "explanation": "A sentinel/dummy node ensures the real head always has a predecessor, simplifying pointer logic."},
    {"id": "q-ex9", "topic": "Trees", "difficulty": "Advanced", "question": "What is the time complexity to visit every node of a Binary Tree with `n` nodes in DFS?", "options": ["O(log n)", "O(n)", "O(n log n)", "O(n^2)"], "answer_index": 1, "explanation": "Every node is visited once during DFS traversal -> O(n) time and O(h) call-stack space."},
    {"id": "q-ex10", "topic": "Graphs", "difficulty": "Advanced", "question_type": "complexity", "question": "What space complexity does an adjacency list use for a graph with V vertices and E edges?", "options": ["O(V^2)", "O(V + E)", "O(1)", "O(E^2)"], "answer_index": 1, "explanation": "Each vertex stores only its actual outgoing edges, far more efficient than an O(V²) matrix for sparse graphs."},
    {"id": "q-ex11", "topic": "Dynamic Programming", "difficulty": "Intermediate", "question_type": "conceptual", "question": "Which Python decorator instantly adds top-down memoization to a recursive function?", "options": ["@staticmethod", "@functools.lru_cache", "@property", "@classmethod"], "answer_index": 1, "explanation": "`@functools.lru_cache(maxsize=None)` caches return values keyed by function arguments."},
    {"id": "q-ex12", "topic": "Arrays", "difficulty": "Beginner", "question_type": "predict_output", "question": "What does `print([1, 2, 3][1:])` output in Python?", "options": ["[1, 2]", "[2, 3]", "[1, 3]", "IndexError"], "answer_index": 1, "explanation": "List slicing `[1:]` starts at index 1 and continues to the end, returning `[2, 3]`."},
    {"id": "q-ex13", "topic": "Strings", "difficulty": "Beginner", "question_type": "predict_output", "question": "What does `print('abc' * 2 + 'd')` output?", "options": ["abcdabcd", "abcabcd", "aabbccd", "TypeError"], "answer_index": 1, "explanation": "String multiplication repeats `'abc'` twice giving `'abcabc'`, then `+ 'd'` yields `'abcabcd'`."},
    {"id": "q-ex14", "topic": "Arrays", "difficulty": "Intermediate", "question_type": "find_bug", "question": "What is the bug in `def append_item(x, lst=[]): lst.append(x); return lst`?", "options": ["SyntaxError on default parameter", "Mutable default list is shared across all calls", "`append` returns None", "Cannot pass integers to lists"], "answer_index": 1, "explanation": "Python evaluates default argument `[]` once at function definition time, so state leaks between calls. Use `lst=None`."},
    {"id": "q-ex15", "topic": "Searching", "difficulty": "Intermediate", "question_type": "find_bug", "question": "In binary search with `while left <= right`, what bug causes an infinite loop when target is missing?", "options": ["Using `mid = (left + right) // 2`", "Setting `left = mid` instead of `left = mid + 1`", "Returning `-1` after loop", "Sorting input first"], "answer_index": 1, "explanation": "When `left == mid`, keeping `left = mid` prevents the search interval from shrinking."},
    {"id": "q-ex16", "topic": "Sorting", "difficulty": "Intermediate", "question_type": "complexity", "question": "What is the average and worst-case time complexity of Python's `list.sort()` (Timsort)?", "options": ["O(n) / O(n^2)", "O(n log n) / O(n log n)", "O(n) / O(n log n)", "O(log n) / O(n)"], "answer_index": 1, "explanation": "Timsort is O(n) on already-sorted data and O(n log n) in both average and worst cases."},
    {"id": "q-ex17", "topic": "Recursion", "difficulty": "Beginner", "question_type": "predict_output", "question": "What does `def f(n): return 0 if n <= 0 else n + f(n-1); print(f(4))` output?", "options": ["4", "6", "10", "24"], "answer_index": 2, "explanation": "`4 + 3 + 2 + 1 + 0 = 10`."},
    {"id": "q-ex18", "topic": "Stacks", "difficulty": "Intermediate", "question_type": "predict_output", "question": "After `st = []; st.append(1); st.append(2); st.pop(); st.append(3)`, what is `st[-1]`?", "options": ["1", "2", "3", "IndexError"], "answer_index": 2, "explanation": "`pop()` removes `2`, then `append(3)` pushes `3` onto the top of the stack."},
    {"id": "q-ex19", "topic": "Queues", "difficulty": "Beginner", "question_type": "complexity", "question": "What is the time complexity of `deque.popleft()` compared to `list.pop(0)`?", "options": ["O(n) vs O(1)", "O(1) vs O(n)", "O(log n) vs O(n)", "Both are O(1)"], "answer_index": 1, "explanation": "`deque.popleft()` is O(1) while `list.pop(0)` shifts all remaining elements in O(n)."},
    {"id": "q-ex20", "topic": "Trees", "difficulty": "Intermediate", "question_type": "find_bug", "question": "Why does checking only `node.left.val < node.val < node.right.val` fail to validate a BST?", "options": ["It causes infinite recursion", "A deeper descendant can still violate an ancestor's range bound", "BSTs allow duplicate keys", "Right subtree must always be empty"], "answer_index": 1, "explanation": "Every node in the left subtree must be less than ALL ancestors above it where it branched left, so pass `(low, high)` bounds."},
]

HR_INTERVIEW_BANK: List[Dict[str, Any]] = [
    {
        "difficulty": "Beginner",
        "mode": "hr",
        "question": "Tell me about a time you got stuck on a difficult bug or problem. How did you approach solving it?",
            "criteria": ['Describe the difficult problem and how it was reproduced', 'Explain concrete debugging actions and investigation', 'Describe the result and a lesson learned'],
        "hint": "Use the STAR method: Situation, Task, Action (debugging steps), Result (what you learned).",
        "key_points": ["debug", "isolate", "isolated", "test", "learned", "reproduce", "reproduced", "root cause", "result", "fixed"],
        "sample_solution": "Briefly state the bug (Situation), what needed fixing (Task), how you reproduced and isolated the root cause with targeted checks (Action), and the outcome plus what habit you adopted afterward (Result).",
    },
    {
        "difficulty": "Intermediate",
        "mode": "hr",
        "question": "How do you prioritize tasks when you have multiple deadlines or competing project requirements?",
            "criteria": ['Describe how impact and deadlines guide prioritization', 'Explain trade-offs and a concrete planning approach', 'Describe communicating priorities to stakeholders'],
        "hint": "Mention impact, dependencies, clear communication, and breaking work into milestones.",
        "key_points": ["priority", "impact", "deadline", "communicate", "trade-off", "milestone", "plan"],
        "sample_solution": "Assess impact and blocking dependencies first, break deliverables into small verifiable milestones, communicate realistic timelines and trade-offs early, and re-evaluate as blockers change.",
    },
    {
        "difficulty": "Advanced",
        "mode": "hr",
        "question": "Describe a technical disagreement you had with a teammate or peer and how you resolved it constructively.",
            "criteria": ['Describe the disagreement and listen to both perspectives', 'Explain how evidence or a trial informed the decision', 'Describe the constructive resolution and outcome'],
        "hint": "Focus on evidence, trade-offs, listening objectively, and team alignment rather than winning.",
        "key_points": ["listen", "data", "trade-off", "prototype", "align", "feedback", "team"],
        "sample_solution": "Listen to understand the other perspective, compare approaches objectively using measurable criteria or a small benchmark/prototype, document trade-offs, and commit fully once the team decides.",
    },
]
