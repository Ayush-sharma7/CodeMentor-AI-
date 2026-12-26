from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

MAX_CHUNK_CHARS = 1100
CHUNK_OVERLAP_CHARS = 180
MIN_RELEVANCE_SCORE = 0.08


class LocalRAGEngine:
    """Lexical TF-IDF + cosine similarity retrieval over Markdown guides in knowledge_base/.

    Note: This is keyword/lexical TF-IDF retrieval (not embedding-based semantic search).
    """

    def __init__(self, kb_dir: Path, writable_dir: Path | None = None) -> None:
        self.kb_dir = kb_dir
        self.writable_dir = writable_dir or kb_dir
        self.chunks: List[Dict[str, Any]] = []
        self.vectorizer: TfidfVectorizer | None = None
        self.matrix = None
        self.reload()

    def _split_with_overlap(self, body: str, max_chars: int = MAX_CHUNK_CHARS, overlap: int = CHUNK_OVERLAP_CHARS) -> List[str]:
        if len(body) <= max_chars:
            return [body]
        parts: List[str] = []
        start = 0
        while start < len(body):
            end = min(len(body), start + max_chars)
            if end < len(body):
                # Prefer breaking at a paragraph or newline boundary
                nl = body.rfind("\n", start + max_chars // 2, end)
                if nl > start:
                    end = nl
            piece = body[start:end].strip()
            if len(piece) >= 40:
                parts.append(piece)
            if end >= len(body):
                break
            start = max(start + 1, end - overlap)
        return parts or [body[:max_chars]]

    def _chunk_markdown(self, text: str, source_name: str) -> List[Dict[str, Any]]:
        sections = re.split(r"(?m)^(?=#{1,3}\s+)", text.strip())
        chunks: List[Dict[str, Any]] = []
        heading_stack: Dict[int, str] = {}
        seen_hashes: set[str] = set()

        for idx, section in enumerate(sections):
            cleaned = section.strip()
            if not cleaned:
                continue
            lines = cleaned.splitlines()
            first = lines[0].strip()
            heading_match = re.match(r"^(#{1,3})\s+(.+)$", first)
            if heading_match:
                level = len(heading_match.group(1))
                heading = heading_match.group(2).strip()
                heading_stack[level] = heading
                for k in list(heading_stack.keys()):
                    if k > level:
                        del heading_stack[k]
                heading_path = " > ".join(heading_stack[k] for k in sorted(heading_stack))
                body = "\n".join(lines[1:]).strip()
            else:
                heading = source_name
                heading_path = source_name
                body = cleaned

            if len(body) < 40:
                continue

            for sub_idx, piece in enumerate(self._split_with_overlap(body)):
                norm_key = hashlib.sha256(re.sub(r"\s+", " ", piece.lower()).encode("utf-8")).hexdigest()
                if norm_key in seen_hashes:
                    continue
                seen_hashes.add(norm_key)
                chunk_text = f"# {heading}\n{piece}" if heading_match else piece
                chunks.append(
                    {
                        "id": f"{source_name}::sec{idx}_{sub_idx}",
                        "source": source_name,
                        "title": heading,
                        "heading_path": heading_path,
                        "section_index": idx,
                        "char_count": len(chunk_text),
                        "content": chunk_text[:1200],
                    }
                )
        return chunks

    def _all_md_files(self) -> List[Path]:
        seen: Dict[str, Path] = {}
        dirs = [self.kb_dir]
        if self.writable_dir != self.kb_dir:
            dirs.append(self.writable_dir)
        for d in dirs:
            if d.exists():
                for md_file in sorted(d.glob("*.md")):
                    seen[md_file.name] = md_file
        return [seen[k] for k in sorted(seen)]

    def reload(self) -> int:
        try:
            self.writable_dir.mkdir(parents=True, exist_ok=True)
        except OSError:
            pass
        chunks: List[Dict[str, Any]] = []
        global_hashes: set[str] = set()
        for md_file in self._all_md_files():
            try:
                text = md_file.read_text(encoding="utf-8", errors="ignore")
                for c in self._chunk_markdown(text, md_file.name):
                    h = hashlib.sha256(re.sub(r"\s+", " ", c["content"].lower()).encode("utf-8")).hexdigest()
                    if h in global_hashes:
                        continue
                    global_hashes.add(h)
                    chunks.append(c)
            except OSError:
                continue

        self.chunks = chunks
        if not chunks:
            self.vectorizer = None
            self.matrix = None
            return 0

        corpus = [f"{c['heading_path']} {c['title']} {c['content']}" for c in chunks]
        self.vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            max_features=4000,
        )
        self.matrix = self.vectorizer.fit_transform(corpus)
        return len(chunks)

    def retrieve(self, query: str, top_k: int = 3, min_score: float = MIN_RELEVANCE_SCORE) -> List[Dict[str, Any]]:
        if not query or not query.strip() or not self.chunks or self.vectorizer is None or self.matrix is None:
            return []
        q_vec = self.vectorizer.transform([query])
        scores = cosine_similarity(q_vec, self.matrix).flatten()
        if np.max(scores) <= 0:
            return []
        top_indices = np.argsort(scores)[::-1]
        results: List[Dict[str, Any]] = []
        seen_sources_titles: set[tuple[str, str]] = set()
        for i in top_indices:
            score = float(scores[i])
            if score < min_score:
                break
            chunk = self.chunks[i]
            dedup_key = (chunk["source"], chunk["title"])
            if dedup_key in seen_sources_titles:
                continue
            seen_sources_titles.add(dedup_key)
            item = dict(chunk)
            item["score"] = round(score, 3)
            item["retrieval_method"] = "tfidf-lexical"
            results.append(item)
            if len(results) >= max(1, top_k):
                break
        return results

    def add_document(self, filename: str, content: str) -> Dict[str, Any]:
        safe_name = re.sub(r"[^a-zA-Z0-9_\-]", "_", Path(filename).stem)[:60] or "custom_note"
        self.writable_dir.mkdir(parents=True, exist_ok=True)
        target = self.writable_dir / f"{safe_name}.md"
        target.write_text(content.strip() + "\n", encoding="utf-8")
        total_chunks = self.reload()
        return {"source": target.name, "total_chunks": total_chunks, "total_docs": len(self.list_documents())}

    def list_documents(self) -> List[Dict[str, Any]]:
        docs = []
        for md_file in self._all_md_files():
            docs.append(
                {
                    "name": md_file.name,
                    "size_bytes": md_file.stat().st_size,
                    "chunks": sum(1 for c in self.chunks if c["source"] == md_file.name),
                }
            )
        return docs
