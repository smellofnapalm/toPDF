from tkinter import ttk, filedialog, Tk, PhotoImage, StringVar
from PIL import Image
from types import SimpleNamespace
import os
import re
import calendar
import time


def start_work():
    filepath = filedialog.askdirectory()
    if filepath != "":
        namespace = SimpleNamespace(**{'type': type.get(), 'ordering': ordering.get(), 'today': today.get(), 'path': filepath})
        make_pdf(namespace)
        print('Файл успешно создан!')


def all_photo_filenames(namespace):
    all_photo_names = []

    year, month, day = time.gmtime(time.time())[:3]

    time_today = calendar.timegm((year, month, day, 0, 0, 0))

    path = None
    if namespace.path != 'this':
        path = namespace.path
        os.chdir(path)

    for f in os.listdir(path):
        if re.fullmatch(".*." + namespace.type, f) is not None \
                and (os.path.getmtime(f) >= time_today or namespace.today != 'yes'):
            all_photo_names.append(f)

    if namespace.ordering == 'time':
        all_photo_names.sort(key=lambda x: os.path.getmtime(x))
    elif namespace.ordering == 'name':
        all_photo_names.sort()
    elif namespace.ordering == 'any_value':
        all_photo_names.sort(key=lambda x: int(re.findall("[0-9]+", x)[0]))
    elif namespace.ordering == 'value':
        all_photo_names.sort(key=lambda x: int(re.findall("\([0-9]+\)", x)[0][1:-1]))

    return all_photo_names


def make_pdf(namespace):
    images = [Image.open(f) for f in all_photo_filenames(namespace)]

    pdf_path = f"Scan_{''.join(time.strftime('%Y %m %d', time.gmtime(time.time())).split(' '))}.pdf"

    images[0].save(
        pdf_path, "PDF", resolution=100.0, save_all=True, append_images=images[1:]
    )


if __name__ == '__main__':
    root = Tk()
    root.winfo_toplevel().title("makePDF")
    photo = PhotoImage(file='icon.png')
    root.wm_iconphoto(False, photo)

    frm = ttk.Frame(root, padding=20)
    frm.grid()

    type = StringVar()
    types = ["jpg", "png"]
    ttk.Label(frm, text="Тип файлов: ").grid(column=0, row=0)
    types_combobox = ttk.Combobox(frm, values=types, textvariable=type)
    types_combobox.grid(column=1, row=0)
    types_combobox.set(types[0])

    ordering = StringVar()
    orderings = ["time", "name", "any_value", "value"]
    ttk.Label(frm, text="Порядок объединения файлов: ").grid(column=0, row=1)
    orderings_combobox = ttk.Combobox(frm, values=orderings, textvariable=ordering)
    orderings_combobox.grid(column=1, row=1)
    orderings_combobox.set(orderings[0])

    today = StringVar()
    todays = ["today", "any_time"]
    ttk.Label(frm, text="Только сегодняшние файлы? ").grid(column=0, row=2)
    todays_combobox = ttk.Combobox(frm, values=todays, textvariable=today)
    todays_combobox.grid(column=1, row=2)
    todays_combobox.set(todays[0])

    ttk.Label(frm, text="Выбрать директорию с файлами: ").grid(column=0, row=3)
    ttk.Button(frm, text="Open directory", command=start_work).grid(column=1, row=3)

    root.mainloop()