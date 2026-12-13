#!/usr/bin/env python3
"""Shared keyword derivation (Pass 2, decision #2).

A slot's keyword-source text = section heading + alt + nearby copy / AI-prompt.
derive_keywords() turns that into a concise stock-search phrase plus synonym
variants, reusing the v1.13 synonym engine from recycle.py. Called from three
places: new-slot suggestions (scan_repo --merge), copy-changed suggestions
(scan_repo --merge), and recycle search expansion (recycle.py already embeds the
same SYNONYMS map). Suggestions are advisory: they are shown for human review and
never auto-searched or auto-placed (decision #4).
"""
import re

try:
    from recycle import SYNONYMS as _SYN, synonym_variants as _variants
except Exception:  # keep usable even if recycle import fails
    _SYN = {}
    def _variants(kw, syn):
        return []

STOP = set((
    "a an the of and or to in on for with at by from into over under this that these those "
    "is are was were be been being it its as your you our we their his her them they he she "
    "him very more most much many few image images photo photos picture pictures shot view "
    "showing show shows depicting featuring featured person people background banner hero "
    "section page site website above below here there where when which while also new"
).split())


def _clean_words(s, cap=8):
    s = re.sub(r"<[^>]+>", " ", str(s or ""))
    s = re.sub(r"[^a-z0-9 ]", " ", s.lower())
    out = []
    for w in s.split():
        if len(w) > 2 and w not in STOP and w not in out:
            out.append(w)
        if len(out) >= cap:
            break
    return out


def keywords_from_parts(heading="", alt="", copy="", prompt="", cap=6):
    """alt and the AI prompt are the strongest human signals for what the image
    should depict; heading next; nearby copy fills in."""
    for primary in (alt, prompt, heading):
        w = _clean_words(primary, cap)
        if len(w) >= 2:
            return " ".join(w[:cap])
    return " ".join(_clean_words(" ".join([heading, copy]), cap))


def derive_keywords(slot, extra_syn=None):
    heading = slot.get("_heading") or slot.get("section") or ""
    alt = slot.get("new_alt") or slot.get("current_alt") or ""
    copy = slot.get("_copy") or slot.get("kw_source") or ""
    prompt = slot.get("intent_prompt") or ""
    phrase = keywords_from_parts(heading, alt, copy, prompt)
    syn = dict(_SYN)
    if extra_syn:
        syn.update(extra_syn)
    variants = _variants(phrase, syn) if phrase else []
    return {"keywords": phrase, "variants": variants}
