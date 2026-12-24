from __future__ import annotations

import re
from pathlib import Path
from typing import List, Dict, Any

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


class LocalRAGEngine:
    """TF-IDF + cosine similarity RAG engine over Markdown files in knowledge_base/."""

    def __init__(self, kb_dir: Path, writable_dir: Path | None = None) -> None:
        self.kb_dir = kb_dir
        self.writable_dir = writable_dir or kb_dir
        self.chunks: List[Dict[str, Any]] = []
        self.vectorizer: TfidfVectorizer | None = None
        self.matrix = None
        self.reload()

    def _chunk_markdown(self, text: str, source_name: str) -> List[Dict[str, Any]]:
        sections = re.split(r"(?m)^(?=#{1,3}\s+)", text.strip())
        chunks: List[Dict[str, Any]] = []
        for idx, section in enumerate(sections):
            cleaned = section.strip()
            if len(cleaned) < 40:
                continue
            lines = cleaned.splitlines()
            heading = lines[0].lstrip("#").strip() if lines[0].startswith("#") else source_name
            body = "\n".join(lines[1:]).strip() if lines[0].startswith("#") else cleaned
            if not body:
                continue
            chunks.append(
                {
                    "id": f"{source_name}::sec{idx}",
                    "source": source_name,
                    "title": heading,
                    "content": cleaned[:1200],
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
        for md_file in self._all_md_files():
            try:
                text = md_file.read_text(encoding="utf-8", errors="ignore")
                chunks.extend(self._chunk_markdown(text, md_file.name))
            except OSError:
                continue

        self.chunks = chunks
        if not chunks:
            self.vectorizer = None
            self.matrix = None
            return 0

        corpus = [f"{c['title']} {c['content']}" for c in chunks]
        self.vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            max_features=4000,
        )
        self.matrix = self.vectorizer.fit_transform(corpus)
        return len(chunks)

    def retrieve(self, query: str, top_k: int = 3) -> List[Dict[str, Any]]:
        if not query.strip() or not self.chunks or self.vectorizer is None or self.matrix is None:
            return []
        q_vec = self.vectorizer.transform([query])
        scores = cosine_similarity(q_vec, self.matrix).flatten()
        if np.max(scores) <= 0:
            return []
        top_indices = np.argsort(scores)[::-1][:top_k]
        results = []
        for i in top_indices:
            score = float(scores[i])
            if score < 0.04:
                continue
            item = dict(self.chunks[i])
            item["score"] = round(score, 3)
            results.append(item)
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
