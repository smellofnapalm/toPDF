import unittest
from contextlib import closing
from datetime import date
from io import BytesIO
from unittest.mock import patch

from PIL import Image
from pypdf import PdfReader, PdfWriter
from werkzeug.datastructures import FileStorage
from werkzeug.http import parse_options_header

from app import InputFileError, app, append_file, output_filename


def image_file(image_format, size, color, mode="RGB", orientation=None):
    source = BytesIO()
    with Image.new(mode, size, color) as image:
        if orientation is None:
            image.save(source, image_format)
        else:
            exif = image.getexif()
            exif[274] = orientation
            image.save(source, image_format, exif=exif)
    source.seek(0)
    return source


def pdf_file(widths, password=None):
    source = BytesIO()
    writer = PdfWriter()
    for width in widths:
        writer.add_blank_page(width, 300)
    if password is not None:
        writer.encrypt(password)
    writer.write(source)
    source.seek(0)
    return source


class FilenameTests(unittest.TestCase):
    def test_cleans_filename_and_normalizes_extension(self):
        self.assertEqual(output_filename("  Геометрия: 7.PDF  "), "Геометрия_ 7.pdf")
        self.assertEqual(output_filename("NUL.pdf"), "_NUL.pdf")
        self.assertEqual(output_filename("a" * 130), "a" * 120 + ".pdf")

    def test_empty_name_uses_date(self):
        with patch("app.date") as today:
            today.today.return_value = date(2026, 11, 11)
            self.assertEqual(output_filename(" "), "Scan_20261111.pdf")


class InputFileTests(unittest.TestCase):
    def test_jpeg_applies_exif_before_manual_rotation(self):
        writer = PdfWriter()
        with image_file("JPEG", (200, 100), "blue", orientation=6) as source:
            upload = FileStorage(source, "scan.JPG")
            append_file(writer, upload, 90)
        page = writer.pages[0]
        self.assertEqual((page.mediabox.width, page.mediabox.height), (72, 144))
        self.assertEqual(page.rotation, 90)

    def test_transparent_png_is_composited_over_white(self):
        writer = PdfWriter()
        with image_file("PNG", (40, 40), (255, 0, 0, 0), "RGBA") as source:
            append_file(writer, FileStorage(source, "scan.png"), 0)
        with list(writer.pages[0].images)[0].image as rendered:
            self.assertEqual(rendered.getpixel((0, 0)), (255, 255, 255))

    def test_rejects_invalid_or_unsupported_files(self):
        cases = [
            ("corrupt.png", BytesIO(b"invalid image"), 0, "изображение"),
            ("corrupt.pdf", BytesIO(), 0, "прочитать PDF"),
            ("empty.pdf", pdf_file([]), 0, "нет страниц"),
            ("locked.pdf", pdf_file([200], password="test"), 0, "паролем"),
            ("rotated.pdf", pdf_file([200]), 90, "Поворот"),
            ("text.txt", BytesIO(b"text"), 0, "Поддерживаются"),
        ]
        for name, source, rotation, message in cases:
            with self.subTest(name=name), closing(FileStorage(source, name)) as upload:
                with self.assertRaisesRegex(InputFileError, message):
                    append_file(PdfWriter(), upload, rotation)


class AppTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_index_and_queue_module_are_served(self):
        with self.client.get("/") as index:
            self.assertEqual(index.status_code, 200)
            self.assertIn(b'type="module"', index.data)
        with self.client.get("/static/queue.mjs") as script:
            self.assertEqual(script.status_code, 200)
            self.assertIn("javascript", script.mimetype)

    def test_merge_preserves_upload_order_and_pdf_page_order(self):
        data = {
            "files": [
                (image_file("JPEG", (100, 200), "blue"), "first.jpeg"),
                (pdf_file([220, 330]), "middle.pdf"),
                (image_file("PNG", (200, 100), "red"), "last.png"),
            ],
            "rotations": "[90, 0, 180]",
            "filename": "Конспект.pdf",
        }
        with self.client.post("/merge", data=data, buffered=True) as response:
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.mimetype, "application/pdf")
            disposition, options = parse_options_header(response.headers["Content-Disposition"])
            self.assertEqual(disposition, "attachment")
            self.assertEqual(options["filename"], "Конспект.pdf")
            pages = PdfReader(BytesIO(response.data)).pages
            self.assertEqual([page.mediabox.width for page in pages], [72, 220, 330, 144])
            self.assertEqual([page.rotation for page in pages], [90, 0, 0, 180])

    def test_defaults_to_unrotated_pages(self):
        data = {"files": (image_file("PNG", (100, 200), "red"), "scan.png")}
        with self.client.post("/merge", data=data, buffered=True) as response:
            self.assertEqual(response.status_code, 200)
            self.assertEqual(PdfReader(BytesIO(response.data)).pages[0].rotation, 0)

    def test_empty_request_or_invalid_angles_return_bad_request(self):
        with self.client.post("/merge") as response:
            self.assertEqual(response.status_code, 400)
        for angles in ["invalid", "null", "[]", "[true]", "[360]", "[90.0]"]:
            with self.subTest(angles=angles):
                data = {"files": (BytesIO(b"unused"), "scan.png"), "rotations": angles}
                with self.client.post("/merge", data=data) as response:
                    self.assertEqual(response.status_code, 400)
                    self.assertIn("углы поворота", response.json["error"])

    def test_file_error_names_the_failed_upload(self):
        data = {"files": [(pdf_file([200]), "ok.pdf"), (BytesIO(b"broken"), "bad.png")]}
        with self.client.post("/merge", data=data) as response:
            self.assertEqual(response.status_code, 400)
            self.assertIn("bad.png", response.json["error"])

    def test_cross_origin_upload_is_forbidden(self):
        with self.client.post("/merge", headers={"Origin": "https://example.org"}) as response:
            self.assertEqual(response.status_code, 403)
