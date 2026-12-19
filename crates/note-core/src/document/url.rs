//! URL scheme checks shared by every exporter and importer.
//!
//! A URL parser strips ASCII control characters (tab, LF, CR, …) from anywhere
//! inside a URL and trims surrounding whitespace before it resolves the scheme,
//! so a raw prefix test on the stored text lets `java&#9;script:` reach the
//! renderer as `javascript:`. Normalize the way a parser does, then decide.

/// Lowercase candidate with every ASCII control character removed, which is how
/// a browser resolves the scheme of `url`. Spaces are preserved on purpose: a
/// space terminates scheme parsing, so `java script:` stays a relative URL.
fn resolved_scheme_prefix(url: &str) -> String {
    url.trim()
        .chars()
        .filter(|character| !character.is_ascii_control())
        .collect::<String>()
        .to_ascii_lowercase()
}

/// `javascript:` / `vbscript:` in any spelling a URL parser would accept.
pub(crate) fn is_script_url(url: &str) -> bool {
    let candidate = resolved_scheme_prefix(url);
    candidate.starts_with("javascript:") || candidate.starts_with("vbscript:")
}

/// Any `data:` payload, including `data:image/svg+xml`, which can carry script
/// when a browser navigates to it instead of rendering it as an image.
pub(crate) fn is_data_url(url: &str) -> bool {
    resolved_scheme_prefix(url).starts_with("data:")
}

/// Hyperlink targets: exported HTML/Word, imported HTML and SVG `<a>`/`<use>`.
pub(crate) fn is_blocked_href(url: &str) -> bool {
    is_script_url(url) || is_data_url(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_script_schemes_in_every_parser_accepted_spelling() {
        for url in [
            "javascript:alert(1)",
            "JaVaScRiPt:alert(1)",
            "  javascript:alert(1)  ",
            "java\tscript:alert(1)",
            "java\nscript:alert(1)",
            "java\rscript:alert(1)",
            "\u{1}javascript:alert(1)",
            "vbscript:msgbox(1)",
            "vb\tscript:msgbox(1)",
        ] {
            assert!(is_script_url(url), "must block {url:?}");
            assert!(is_blocked_href(url), "must block {url:?}");
        }
    }

    #[test]
    fn blocks_every_data_payload_for_hyperlinks() {
        for url in [
            "data:text/html;base64,PHNjcmlwdD4=",
            "data:image/svg+xml;base64,PHN2Zy8+",
            "DATA:image/png;base64,iVBORw0KGgo=",
            "da\tta:text/html,<script>alert(1)</script>",
        ] {
            assert!(is_data_url(url), "must block {url:?}");
            assert!(is_blocked_href(url), "must block {url:?}");
        }
    }

    #[test]
    fn keeps_ordinary_links_and_relative_targets() {
        for url in [
            "https://example.com/a?b=1&c=2",
            "http://example.com",
            "mailto:someone@example.com",
            "tel:+8610000",
            "note://note/2F1B",
            "#anchor",
            "./relative/path.html",
            "java script:alert(1)",
        ] {
            assert!(!is_blocked_href(url), "must keep {url:?}");
        }
    }
}
