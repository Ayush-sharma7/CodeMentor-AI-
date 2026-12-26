from __future__ import annotations

import hashlib
import logging
import math
import os
import re
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import requests
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .config import GEMINI_API_KEY, SUPABASE_CONFIGURED, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL

logger = logging.getLogger("codementor.rag")

MAX_CHUNK_CHARS = 1100
CHUNK_OVERLAP_CHARS = 180
MIN_RELEVANCE_SCORE = 0.08
ENABLE_HYBRID_EMBEDDINGS = os.getenv("ENABLE_HYBRID_EMBEDDINGS", "false").strip().lower() == "true"
GEMINI_EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "text-embedding-004").strip()
SUPABASE_STORAGE_BUCKET = os.getenv("SUPABASE_STORAGE_BUCKET", "").strip()

_STOPWORDS = {
    "the", "is", "in", "at", "of", "on", "and", "or", "a", "an", "to", "for", "with", "by", "as",
    "this", "that", "it", "from", "be", "are", "was", "were", "can", "will", "not", "use", "using",
}


def _tokenize_bm25(text: str) -> List[str]:
    return [t for t in re.findall(r"[a-z0-9_]+", (text or "").lower()) if len(t) > 1 and t not in _STOPWORDS]


class _BM25Index:
    """Lightweight Okapi BM25 index (zero extra dependencies)."""

    def __init__(self, corpus_texts: List[str], k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self.docs = [_tokenize_bm25(t) for t in corpus_texts]
        self.n_docs = len(self.docs)
        self.doc_lens = [len(d) for d in self.docs]
        self.avg_dl = (sum(self.doc_lens) / self.n_docs) if self.n_docs else 1.0
        self.tfs = [Counter(d) for d in self.docs]
        df: Counter[str] = Counter()
        for tf in self.tfs:
            for term in tf:
                df[term] += 1
        self.idf: Dict[str, float] = {
            term: math.log(1.0 + (self.n_docs - freq + 0.5) / (freq + 0.5))
            for term, freq in df.items()
        }

    def score(self, query: str) -> np.ndarray:
        q_terms = _tokenize_bm25(query)
        scores = np.zeros(self.n_docs, dtype=np.float64)
        if not q_terms or not self.n_docs:
            return scores
        for term in q_terms:
            idf = self.idf.get(term)
            if not idf:
                continue
            for idx, tf_map in enumerate(self.tfs):
                tf = tf_map.get(term, 0)
                if not tf:
                    continue
                dl = self.doc_lens[idx]
                denom = tf + self.k1 * (1.0 - self.b + self.b * (dl / self.avg_dl))
                scores[idx] += idf * ((tf * (self.k1 + 1.0)) / denom)
        return scores


class EmbeddingProvider:
    """Modular embedding interface. Uses Gemini embeddings only when explicitly opted in."""

    def __init__(self) -> None:
        self.enabled = bool(ENABLE_HYBRID_EMBEDDINGS and GEMINI_API_KEY)
        self._client = None
        if self.enabled:
            try:
                from google import genai  # type: ignore

                self._client = genai.Client(api_key=GEMINI_API_KEY)
            except Exception as exc:
                logger.warning("Gemini embedding provider disabled (%s); using BM25+TF-IDF lexical fallback.", exc)
                self.enabled = False

    def embed_texts(self, texts: List[str]) -> np.ndarray | None:
        if not self.enabled or not self._client or not texts:
            return None
        try:
            resp = self._client.models.embed_content(model=GEMINI_EMBEDDING_MODEL, contents=texts)
            embs = getattr(resp, "embeddings", None)
            if not embs:
                return None
            return np.array([e.values for e in embs], dtype=np.float32)
        except Exception as exc:
            logger.warning("Embedding request failed (%s); falling back to lexical retrieval.", exc)
            return None


def _persist_to_supabase_storage(filename: str, content: str) -> bool:
    """Optional persistent object storage upload when SUPABASE_STORAGE_BUCKET is configured."""
    if not (SUPABASE_CONFIGURED and SUPABASE_STORAGE_BUCKET):
        return False
    safe_filename = Path(filename).name
    if not safe_filename.endswith(".md") or ".." in safe_filename or "/" in filename or "\\" in filename:
        return False
    try:
        url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/{SUPABASE_STORAGE_BUCKET}/kb/{safe_filename}"
        resp = requests.post(
            url,
            headers={
                "apikey": SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
                "Content-Type": "text/markdown; charset=utf-8",
                "x-upsert": "true",
            },
            data=content.encode("utf-8"),
            timeout=10,
        )
        return resp.status_code in (200, 201)
    except Exception as exc:
        logger.warning("Supabase Storage KB upload failed for %s: %s", safe_filename, exc)
        return False


def _load_from_supabase_storage(dest_dir: Path) -> int:
    """Download persisted .md documents from Supabase Storage so uploads survive cold starts."""
    if not (SUPABASE_CONFIGURED and SUPABASE_STORAGE_BUCKET):
        return 0
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    loaded = 0
    try:
        list_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/list/{SUPABASE_STORAGE_BUCKET}"
        resp = requests.post(list_url, headers=headers, json={"prefix": "kb/", "limit": 100}, timeout=8)
        if resp.status_code != 200:
            return 0
        items = resp.json() if isinstance(resp.json(), list) else []
        dest_dir.mkdir(parents=True, exist_ok=True)
        for item in items:
            name = Path(str(item.get("name") or "")).name
            if not name.endswith(".md") or ".." in name:
                continue
            obj_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/{SUPABASE_STORAGE_BUCKET}/kb/{name}"
            obj_resp = requests.get(obj_url, headers=headers, timeout=8)
            if obj_resp.status_code == 200 and obj_resp.text.strip():
                (dest_dir / name).write_text(obj_resp.text, encoding="utf-8")
                loaded += 1
    except Exception as exc:
        logger.warning("Supabase Storage KB sync skipped: %s", exc)
    return loaded


def _rrf_fuse(rank_lists: List[List[int]], k: int = 60) -> Dict[int, float]:
    """Reciprocal Rank Fusion over multiple ranked document index lists."""
    fused: Dict[int, float] = {}
    for ranks in rank_lists:
        for rank_pos, doc_idx in enumerate(ranks, start=1):
            fused[doc_idx] = fused.get(doc_idx, 0.0) + 1.0 / (k + rank_pos)
    return fused


class LocalRAGEngine:
    """Hybrid RAG retrieval engine over Markdown guides in knowledge_base/.

    Combines TF-IDF + Okapi BM25 lexical retrieval with optional opt-in Gemini
    semantic embeddings via Reciprocal Rank Fusion (RRF), keeping strict
    confidence thresholds and source versioning metadata.
    """

    def __init__(self, kb_dir: Path, writable_dir: Path | None = None) -> None:
        self.kb_dir = kb_dir
        self.writable_dir = writable_dir or kb_dir
        self.chunks: List[Dict[str, Any]] = []
        self.vectorizer: TfidfVectorizer | None = None
        self.matrix = None
        self.bm25: _BM25Index | None = None
        self.doc_hashes: Dict[str, str] = {}
        self.embeddings = EmbeddingProvider()
        self.chunk_vectors: np.ndarray | None = None
        self.reload()

    def _split_with_overlap(self, body: str, max_chars: int = MAX_CHUNK_CHARS, overlap: int = CHUNK_OVERLAP_CHARS) -> List[str]:
        if len(body) <= max_chars:
            return [body]
        parts: List[str] = []
        start = 0
        while start < len(body):
            end = min(len(body), start + max_chars)
            if end < len(body):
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

    def _chunk_markdown(self, text: str, source_name: str, version_hash: str) -> List[Dict[str, Any]]:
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
                        "version": version_hash[:8],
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
        _load_from_supabase_storage(self.writable_dir)
        chunks: List[Dict[str, Any]] = []
        global_hashes: set[str] = set()
        self.doc_hashes = {}
        for md_file in self._all_md_files():
            try:
                text = md_file.read_text(encoding="utf-8", errors="ignore")
                vhash = hashlib.sha256(text.encode("utf-8")).hexdigest()
                self.doc_hashes[md_file.name] = vhash
                for c in self._chunk_markdown(text, md_file.name, vhash):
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
            self.bm25 = None
            self.chunk_vectors = None
            return 0

        corpus = [f"{c['heading_path']} {c['title']} {c['content']}" for c in chunks]
        self.vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            max_features=4000,
        )
        self.matrix = self.vectorizer.fit_transform(corpus)
        self.bm25 = _BM25Index(corpus)
        self.chunk_vectors = self.embeddings.embed_texts(corpus) if self.embeddings.enabled else None
        return len(chunks)

    def retrieve(self, query: str, top_k: int = 3, min_score: float = MIN_RELEVANCE_SCORE) -> List[Dict[str, Any]]:
        if not query or not query.strip() or not self.chunks or self.vectorizer is None or self.matrix is None:
            return []
        q_vec = self.vectorizer.transform([query])
        tfidf_scores = cosine_similarity(q_vec, self.matrix).flatten()
        max_tfidf = float(np.max(tfidf_scores)) if len(tfidf_scores) else 0.0
        bm25_scores = self.bm25.score(query) if self.bm25 is not None else np.zeros(len(self.chunks))
        max_bm25 = float(np.max(bm25_scores)) if len(bm25_scores) else 0.0

        # Strict lexical confidence gate: prevent irrelevant queries from pulling random guides
        if max_tfidf < min_score and max_bm25 < 1.2:
            return []

        tfidf_ranked = [int(i) for i in np.argsort(tfidf_scores)[::-1] if tfidf_scores[i] >= min_score][:15]
        bm25_ranked = [int(i) for i in np.argsort(bm25_scores)[::-1] if bm25_scores[i] > 0.5][:15]
        rank_lists = [tfidf_ranked, bm25_ranked]
        method = "hybrid-bm25+tfidf"

        sem_scores = None
        if self.chunk_vectors is not None and self.embeddings.enabled:
            q_emb = self.embeddings.embed_texts([query])
            if q_emb is not None and len(q_emb) == 1:
                sem_scores = cosine_similarity(q_emb, self.chunk_vectors).flatten()
                sem_ranked = [int(i) for i in np.argsort(sem_scores)[::-1] if sem_scores[i] >= 0.35][:15]
                if sem_ranked:
                    rank_lists.append(sem_ranked)
                    method = "hybrid-rrf-semantic"

        fused = _rrf_fuse(rank_lists)
        ordered = sorted(fused.items(), key=lambda kv: (kv[1], float(tfidf_scores[kv[0]])), reverse=True)

        results: List[Dict[str, Any]] = []
        seen_sources_titles: set[tuple[str, str]] = set()
        for i, _rrf in ordered:
            base_score = float(tfidf_scores[i])
            bm25_val = float(bm25_scores[i])
            if base_score < min_score and bm25_val < 1.8 and (sem_scores is None or float(sem_scores[i]) < 0.4):
                continue
            chunk = self.chunks[i]
            dedup_key = (chunk["source"], chunk["title"])
            if dedup_key in seen_sources_titles:
                continue
            seen_sources_titles.add(dedup_key)
            item = dict(chunk)
            item["score"] = round(base_score, 3)
            item["bm25_score"] = round(float(bm25_scores[i]), 3)
            item["retrieval_method"] = method
            results.append(item)
            if len(results) >= max(1, top_k):
                break
        return results

    def add_document(self, filename: str, content: str) -> Dict[str, Any]:
        safe_name = re.sub(r"[^a-zA-Z0-9_\-]", "_", Path(filename).stem)[:60] or "custom_note"
        clean_content = content.strip() + "\n"
        new_hash = hashlib.sha256(clean_content.encode("utf-8")).hexdigest()
        duplicate_of = next((name for name, h in self.doc_hashes.items() if h == new_hash), None)

        self.writable_dir.mkdir(parents=True, exist_ok=True)
        target = self.writable_dir / f"{safe_name}.md"
        target.write_text(clean_content, encoding="utf-8")
        persisted_remote = _persist_to_supabase_storage(target.name, clean_content)
        total_chunks = self.reload()
        return {
            "source": target.name,
            "version": new_hash[:8],
            "duplicate_of": duplicate_of,
            "persisted_storage": "supabase-storage" if persisted_remote else "local-disk",
            "total_chunks": total_chunks,
            "total_docs": len(self.list_documents()),
        }

    def list_documents(self) -> List[Dict[str, Any]]:
        docs = []
        for md_file in self._all_md_files():
            docs.append(
                {
                    "name": md_file.name,
                    "size_bytes": md_file.stat().st_size,
                    "version": self.doc_hashes.get(md_file.name, "")[:8],
                    "chunks": sum(1 for c in self.chunks if c["source"] == md_file.name),
                    "storage": "supabase-storage" if (SUPABASE_CONFIGURED and SUPABASE_STORAGE_BUCKET) else "bundled-local",
                }
            )
        return docs
