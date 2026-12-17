"""Copy the V4 Home image fills and reproduce the exact Figma vector instances."""
import ast
import re
import shutil
from pathlib import Path

mobile = Path(__file__).resolve().parents[1]
repo = mobile.parent
source = repo / 'src/components/home/home-glyph.tsx'
assets = mobile / 'assets/figma'
icons = assets / 'home-icons'
icons.mkdir(parents=True, exist_ok=True)
for image in (repo / 'public/bloombite/home').iterdir():
    shutil.copyfile(image, assets / 'home' / image.name)

glyphs = re.findall(r'(\w+): \{ view: "([^\"]+)", paths: <>\s*(.*?)\s*</> \}', source.read_text(), re.S)
if len(glyphs) != 20:
    raise SystemExit(f'Expected 20 Home vector instances; found {len(glyphs)}. Review source changes.')
for name, view, paths in glyphs:
    _, _, width, height = view.split()
    for jsx, svg in [('strokeWidth', 'stroke-width'), ('strokeLinecap', 'stroke-linecap'), ('strokeLinejoin', 'stroke-linejoin')]:
        paths = paths.replace(jsx, svg)
    if name == 'signal':
        paths = paths.replace('stroke="#111827"', 'stroke="#111827" fill="none"')
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="{view}" fill="none">\n{paths}\n</svg>\n'
    (icons / f'{name}.svg').write_text(svg)

source = repo / 'src/components/home/home-discovery-glyph.tsx'
glyphs = re.findall(r'(\w+): \[(\d+), (\d+), <>\s*(.*?)\s*</>\]', source.read_text(), re.S)
if not glyphs:
    raise SystemExit('No Home Discovery vectors in the Figma capture.')
for name, width, height, paths in glyphs:
    for jsx, svg in [('strokeWidth', 'stroke-width'), ('strokeLinecap', 'stroke-linecap'), ('strokeLinejoin', 'stroke-linejoin')]:
        paths = paths.replace(jsx, svg)
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" fill="none">\n{paths}\n</svg>\n'
    (icons / f'discovery-{name}.svg').write_text(svg)

for group, names in [('search', ('dessert.png', 'napoli.jpg')), ('categories', None), ('results', None), ('product', None)]:
    destination = assets / group
    destination.mkdir(exist_ok=True)
    for image in (repo / 'public/bloombite' / group).iterdir():
        if names is None or image.name in names:
            shutil.copyfile(image, destination / image.name)

for group, prefix, count in [
    ('search/search', 'search', 7),
    ('search/no-results', 'no-results', 2),
    ('search/dark-ar-no-results', 'dark-ar-no-results', 2),
    ('categories/categories', 'categories', 18),
    ('search/results', 'results', 14),
    ('search/filters', 'filters', 1),
    ('search/dark-ar-results', 'dark-ar-results', 5),
    ('restaurant/restaurant', 'restaurant', 13),
    ('restaurant/restaurant-dark', 'restaurant-dark-en', 13),
    ('restaurant/restaurant-dark-ar', 'restaurant-dark-ar', 12),
    ('restaurant/restaurant-info', 'restaurant-info-en', 27),
    ('restaurant/restaurant-info-dark-ar', 'restaurant-info-ar', 29),
    ('product/product', 'product', 24),
    ('product/product-dark', 'product-dark-en', 24),
    ('product/product-dark-ar', 'product-dark-ar', 24),
    ('checkout/cart', 'cart', 11),
    ('checkout/cart-dark-ar', 'cart-dark-ar', 13),
    ('checkout/empty-cart', 'empty-cart', 4),
    ('checkout/checkout', 'checkout', 9),
    ('checkout/checkout-dark-ar', 'checkout-dark-ar', 12),
    ('checkout/coupons', 'coupons', 4),
    ('account/dark-ar-coupons', 'coupons-dark-ar', 5),
    ('account/dark-support', 'coupons-dark-en', 12),
    ('account/dark-support', 'help-en-dark', 12),
    ('account/dark-ar-help', 'help-ar-dark', 7),
    ('onboarding/onboarding', 'onboarding-en', 2),
    ('onboarding/auth', 'auth', 8),
    ('onboarding/dark-ar-auth', 'auth-ar-dark', 5),
    ('onboarding/dark-ar-onboarding', 'onboarding-ar-dark', 5),
    ('account/dark-favorites', 'favorites-en-dark', 12),
    ('account/dark-ar-favorites', 'favorites-ar-dark', 15),
    ('account/dark-payment', 'payment-en-dark', 3),
    ('account/dark-ar-payment', 'payment-ar-dark', 5),
    ('account/account', 'profile-en-light', 18),
    ('account/dark-profile', 'profile-en-dark', 15),
    ('account/dark-ar-profile', 'profile-ar-dark', 15),
    ('account/dark-settings', 'settings-en-dark', 11),
    ('account/dark-ar-settings', 'settings-ar-dark', 11),
    ('account/dark-en-address', 'addresses-en-dark', 9),
    ('account/dark-ar-address', 'addresses-ar-dark', 9),
    ('orders/orders', 'orders-en-light', 7),
    ('orders/dark-orders', 'orders-en-dark', 18),
    ('orders/dark-ar-orders', 'orders-ar-dark', 18),
    ('orders/dark-order-detail', 'order-details-en-dark', 20),
    ('orders/dark-ar-order-detail', 'order-details-ar-dark', 21),
    ('status/discovery', 'notices-en-dark', 11),
    ('status/dark-ar-discovery', 'notices-ar-dark', 11),
    ('orders/dark-order-feedback', 'order-feedback-en-dark', 6),
    ('orders/dark-ar-order-feedback', 'order-feedback-ar-dark', 8),
    ('checkout/payment-failed', 'payment-failed', 2),
    ('checkout/confirmation', 'confirmation', 10),
    ('checkout/confirmation-dark', 'confirmation-dark-en', 10),
    ('checkout/confirmation-dark-ar', 'confirmation-dark-ar', 10),
]:
    suffix = 'glyphs' if group in {'restaurant/restaurant-dark', 'restaurant/restaurant-dark-ar', 'product/product-dark', 'product/product-dark-ar', 'checkout/confirmation-dark'} else 'glyph'
    source = repo / f'src/components/{group}-{suffix}.tsx'
    text = source.read_text()
    glyphs = re.findall(r'(\w+): \[(\d+), (\d+), <>\s*(.*?)\s*</>\]', text, re.S)
    if prefix in {'profile-en-light', 'orders-en-light'}:
        glyphs += re.findall(r'(\w+): \[(\d+), (\d+), (<path [^>]+/>)\]', text)
    if len(glyphs) != count:
        raise SystemExit(f'Expected {count} vector instances in {group}; found {len(glyphs)}.')
    for name, width, height, paths in glyphs:
        if prefix in {'profile-en-light', 'orders-en-light'}:
            paths = re.sub(r' key="[^"]+"', '', paths)
        if prefix == 'help-en-dark' and name not in {'search', 'chat', 'phone', 'mail', 'down', 'receipt', 'chevron'}:
            continue
        if prefix == 'coupons-dark-en' and name not in {'promo', 'copy', 'ticket', 'deliveryTicket', 'pizzaTicket'}:
            continue
        for jsx, svg in [('strokeWidth', 'stroke-width'), ('strokeLinecap', 'stroke-linecap'), ('strokeLinejoin', 'stroke-linejoin')]:
            paths = paths.replace(jsx, svg)
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">\n{paths}\n</svg>\n'
        (icons / f'{prefix}-{name}.svg').write_text(svg)

source = repo / 'src/components/checkout/confirmation-confetti.ts'
for mode in ['CONFETTI', 'DARK_CONFETTI', 'DARK_AR_CONFETTI']:
    values = re.search(rf'export const {mode} = (\[.*?\]) as const;', source.read_text(), re.S)
    if values is None:
        raise SystemExit(f'Missing Figma confetti geometry for {mode}.')
    rects = []
    for x, y, width, height, a, b, c, d, opacity, color in ast.literal_eval(values[1]):
        rects.append(f'  <rect width="{width}" height="{height}" rx="{min(width, height) / 2}" transform="matrix({a} {b} {c} {d} {x} {y})" fill="{color}" opacity="{opacity}"/>')
    svg = '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="310" viewBox="0 0 390 310">\n' + '\n'.join(rects) + '\n</svg>\n'
    (icons / f'confirmation-{mode.lower().replace("_", "-")}.svg').write_text(svg)

source = repo / 'src/components/restaurant/restaurant-info-glyph.tsx'
map_paths = re.search(r'<svg viewBox="0 0 318 110"[^>]*>(.*?)</svg>', source.read_text(), re.S)
if map_paths is None:
    raise SystemExit('Missing English Dark Figma map illustration.')
paths = map_paths[1].replace('strokeWidth', 'stroke-width').replace('strokeLinecap', 'stroke-linecap').replace('strokeLinejoin', 'stroke-linejoin')
(icons / 'restaurant-info-en-map.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="318" height="110" viewBox="0 0 318 110">{paths}</svg>\n')

for locale in ['ar', 'en']:
    shutil.copyfile(repo / f'public/bloombite/account/address-map-dark-{locale}.svg', icons / f'addresses-{locale}-dark-map.svg')

commerce = assets / 'account'
commerce.mkdir(exist_ok=True)
for file in ['pasta-alfredo.jpg', 'french-fries.jpg', 'crispy-chicken-burger.jpg']:
    shutil.copyfile(repo / 'public/bloombite/account' / file, commerce / file)

for locale in ('ar', 'en'):
    filename = 'dark-ar-tracking-map.svg' if locale == 'ar' else 'dark-tracking-map.svg'
    shutil.copyfile(repo / 'public/bloombite/orders' / filename, icons / f'tracking-{locale}-dark-map.svg')

onboarding = assets / 'onboarding'
onboarding.mkdir(exist_ok=True)
for file in ('splash-logo.png', 'restaurants.jpg', 'customize.jpg', 'delivery.jpg'):
    shutil.copyfile(repo / 'public/bloombite/onboarding' / file, onboarding / file)
