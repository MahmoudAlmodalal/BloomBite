"""Decode untrusted images and retain only a size-limited, metadata-free JPEG."""

from io import BytesIO

from PIL import Image, ImageOps


def normalized_jpeg(upload):
    if upload.size > 5 * 1024 * 1024:
        raise ValueError
    try:
        with Image.open(upload, formats=["PNG", "JPEG", "WEBP"]) as image:
            if (
                Image.MIME.get(image.format) != upload.content_type
                or image.width * image.height > 12_000_000
                or getattr(image, "is_animated", False)
            ):
                raise ValueError
            image.thumbnail((768, 768))
            photo = ImageOps.exif_transpose(image).convert("RGB")
            photo.info.clear()
            output = BytesIO()
            photo.save(output, "JPEG", quality=85)
            return output.getvalue()
    except (OSError, Image.DecompressionBombError, SyntaxError, EOFError) as exc:
        raise ValueError from exc
