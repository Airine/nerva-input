from best_input_method.lexicon import EnglishLexicon


def test_detects_protected_technical_phrase_without_spaces():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("wozaixiecodereview")

    assert any(match.raw == "code review" for match in matches)
    assert all(match.protected for match in matches)


def test_detects_protected_technical_phrase_with_spaces():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("wozaixie code review")

    assert any(match.raw == "code review" for match in matches)
