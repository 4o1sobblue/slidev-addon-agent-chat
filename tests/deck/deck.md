---
theme: none
addons:
  - ADDON
---

# 見出し <span class="grad">強調</span>

- りんご
- **みかん** を食べる

---
layout: two-cols
---


# 左の列

![写真](/pic.svg)

::right::

```ts {1|2}
const a = 1
const b = 2
```

---

# 図と部品

```mermaid
graph LR
  A[開始] --> B[終了]
```

<div class="cards" data-x="a<b">
  <div class="card">カード1</div>
  <svg width="60" height="60"><circle cx="30" cy="30" r="25" fill="red"/></svg>
</div>

<Counter label="一つ目" />

<Counter label="二つ目" />

---

# 表と数式

| 名前 | 値 |
| --- | --- |
| 甲 | 10 |

$$
E = mc^2
$$

<iframe src="about:blank" width="200" height="60"></iframe>

---
src: ./sub.md
---

---

```yaml
layout: center
```

# ヤマル

- 項目Y
