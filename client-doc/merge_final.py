#!/usr/bin/env python3
"""Merge cover + body into the final client PDF with document metadata."""
from pypdf import PdfReader, PdfWriter

A4_W, A4_H = 595.28, 841.89


def normalize_page_to_a4(page):
    box = page.mediabox
    w, h = float(box.width), float(box.height)
    if abs(w - A4_W) > 0.1 or abs(h - A4_H) > 0.1:
        page.scale_to(A4_W, A4_H)
    return page


writer = PdfWriter()
cover_page = PdfReader('cover.pdf').pages[0]
writer.add_page(normalize_page_to_a4(cover_page))
for page in PdfReader('body.pdf').pages:
    writer.add_page(normalize_page_to_a4(page))

writer.add_metadata({
    '/Title': 'AngluPol Learning Platform - Client Documentation',
    '/Author': 'Muhammad Hamza Mushtaq',
    '/Creator': 'Muhammad Hamza Mushtaq',
    '/Subject': 'Comprehensive product and technical documentation of the AngluPol '
                'English-Polish personalized vocabulary learning platform',
})

with open('AngluPol_Client_Documentation.pdf', 'wb') as f:
    writer.write(f)

r = PdfReader('AngluPol_Client_Documentation.pdf')
print('final pages:', len(r.pages))
print('meta:', dict(r.metadata))
