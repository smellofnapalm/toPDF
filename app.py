import json
import re
from datetime import date
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryFile
from threading import Timer
from webbrowser import open as open_browser

from flask import Flask, jsonify, render_template, request, send_file
from PIL import Image, ImageOps
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PyPdfError
from werkzeug.serving import make_server


app = Flask(__name__)
app.config["TRUSTED_HOSTS"] = ["127.0.0.1", "localhost"]

IMAGE_FORMATS = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG"}
IMAGE_RESOLUTION = 100


class InputFileError(Exception):
    pass


def append_image(writer, source, image_format, rotation):
    with Image.open(source, formats=[image_format]) as image:
        ImageOps.exif_transpose(image, in_place=True)
        with BytesIO() as image_pdf:
            if image.has_transparency_data:
                with image.convert("RGBA") as rgba, Image.new("RGB", image.size, "white") as page:
                    with rgba.getchannel("A") as alpha:
                        page.paste(rgba, mask=alpha)
                    page.save(image_pdf, "PDF", resolution=IMAGE_RESOLUTION, quality=95)
            else:
                with image.convert("RGB") as page:
                    page.save(image_pdf, "PDF", resolution=IMAGE_RESOLUTION, quality=95)
            image_pdf.seek(0)
            page = PdfReader(image_pdf).pages[0]
            writer.add_page(page.rotate(rotation) if rotation else page)


def append_file(writer, upload, rotation):
    extension = Path(upload.filename).suffix.lower()
    try:
        if extension == ".pdf":
            if rotation:
                raise InputFileError("Поворот доступен для JPG и PNG.")
            reader = PdfReader(upload.stream)
            if reader.is_encrypted:
                raise InputFileError("PDF защищён паролем.")
            if not len(reader.pages):
                raise InputFileError("В PDF нет страниц.")
            writer.append(reader)
        elif extension in IMAGE_FORMATS:
            append_image(writer, upload.stream, IMAGE_FORMATS[extension], rotation)
        else:
            raise InputFileError("Поддерживаются файлы JPG, JPEG, PNG и PDF.")
    except (PyPdfError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        message = (
            "Не удалось прочитать PDF."
            if extension == ".pdf"
            else "Не удалось открыть изображение."
        )
        raise InputFileError(message) from error


def output_filename(value):
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", value).strip(" .")
    stem = re.sub(r"\.pdf$", "", stem, flags=re.IGNORECASE)[:120].rstrip(" .")
    first_part = stem.partition(".")[0].rstrip()
    if re.fullmatch(r"CON|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³]", first_part, re.IGNORECASE):
        stem = "_" + stem
    return f"{stem}.pdf" if stem else f"Scan_{date.today():%Y%m%d}.pdf"


@app.get("/")
def index():
    return render_template("index.html", default_filename=output_filename(""))


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify(error="Слишком много файлов для одной сборки."), 413


@app.post("/merge")
def merge():
    origin = request.headers.get("Origin")
    if origin and origin != request.host_url.rstrip("/"):
        return jsonify(error="Откройте приложение по локальному адресу."), 403

    files = request.files.getlist("files")
    if not files:
        return jsonify(error="Добавьте файлы для сборки PDF."), 400

    rotations = request.form.get("rotations")
    try:
        angles = [0] * len(files) if rotations is None else json.loads(rotations)
    except (ValueError, RecursionError):
        angles = None
    if not isinstance(angles, list) or len(angles) != len(files) or any(
        type(angle) is not int or angle not in (0, 90, 180, 270) for angle in angles
    ):
        return jsonify(error="Не удалось прочитать углы поворота."), 400

    writer = PdfWriter()
    for upload, angle in zip(files, angles):
        try:
            append_file(writer, upload, angle)
        except InputFileError as error:
            return jsonify(error=f"«{upload.filename}» — {error}"), 400

    output = TemporaryFile(mode="w+b")
    try:
        writer.write(output)
        output.seek(0)
        return send_file(
            output,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=output_filename(request.form.get("filename", "")),
        )
    except BaseException:
        output.close()
        raise


if __name__ == "__main__":
    with make_server("127.0.0.1", 0, app, threaded=True) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Сборщик PDF — {url}", flush=True)
        browser = Timer(0.2, open_browser, args=(url,))
        browser.daemon = True
        browser.start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
