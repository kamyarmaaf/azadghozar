"""Indexing policy for personal HTML documents, mirrored by frontend/lib/seo.ts."""
import re
from urllib.parse import unquote

PRIVATE_ROBOTS = 'noindex, nofollow'


def is_private_page(path):
    pathname = re.sub(r'/{2,}', '/', unquote(re.split(r'[?#]', path, maxsplit=1)[0]))
    return bool(
        re.match(r'^/(dashboard|organization|alerts|wallet|login|register|forgot-password|account-type|sell|favorites|compare|smart-id|newsletter|resource-not-found)(/|$)', pathname)
        or re.match(r'^/auctions/preview(/|$)', pathname)
        or re.match(r'^/cars/[^/]+/edit(/|$)', pathname)
    )


def private_page_html(html):
    # Keep charset, viewport, fonts and application scripts. Drop any inherited
    # public entity metadata before inserting the single personal-page directive.
    html = re.sub(r'<meta\b(?=[^>]*(?:name\s*=\s*[\"\'](?:robots|googlebot|bingbot|twitter:[^\"\']+)[\"\']|property\s*=\s*[\"\']og:[^\"\']+[\"\']))[^>]*>', '', html, flags=re.I)
    html = re.sub(r'<link\b(?=[^>]*rel\s*=\s*[\"\']canonical[\"\'])[^>]*>', '', html, flags=re.I)
    html = re.sub(r'<script\b(?=[^>]*id\s*=\s*[\"\']content-json-ld[\"\'])[^>]*>.*?</script>', '', html, flags=re.I | re.S)
    return re.sub(r'</head\s*>', '<meta name="robots" content="' + PRIVATE_ROBOTS + '"></head>', html, count=1, flags=re.I)
