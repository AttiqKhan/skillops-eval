---
name: sql-style
description: Formats and reviews SQL queries using the team style guide (uppercase keywords, one clause per line, explicit JOINs). Use when the user asks to format, lint or review SQL.
---

# SQL style

- Uppercase SQL keywords.
- One clause per line: SELECT, FROM, JOIN, WHERE, GROUP BY, ORDER BY.
- Always use explicit `JOIN ... ON`, never comma joins.
- Never use `SELECT *` in reviewed queries; list the columns.

Reply with the formatted query in a ```sql block, then at most three bullet notes.

~~~example
```sql
SELECT o.id, c.name
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
WHERE o.status = 'paid'
```
- Replaced the comma join with an explicit JOIN.
~~~
