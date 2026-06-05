from best_input_method.lexicon import EnglishLexicon


def test_does_not_detect_protected_technical_phrase_without_spaces():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("wozaixiecodereview")

    assert not matches


def test_detects_protected_technical_phrase_with_spaces():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("wozaixie code review")

    assert any(match.raw == "code review" for match in matches)


def test_default_lexicon_includes_short_product_tokens():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("wozaikan cursor code")

    assert [match.raw for match in matches[:2]] == ["cursor", "code"]


def test_default_lexicon_includes_demo_boundary_tokens():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("keyixianzuo mock builtin baseline")

    assert [match.raw for match in matches] == ["mock", "builtin", "baseline"]


def test_default_lexicon_protects_rerank_rewrite_and_token():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("rerank he rewrite yegengfei token")

    assert [match.raw for match in matches] == ["rerank", "rewrite", "token"]


def test_default_lexicon_protects_flow_companion_terms():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("yuanyinshi companion xianzaishihoutaichangzhu flow")

    assert [match.raw for match in matches] == ["companion", "flow"]
