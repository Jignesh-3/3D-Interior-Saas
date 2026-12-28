"""
Indian GST Proforma / Tax Invoice PDF Generator for InteriorSaaS.

Uses ReportLab when installed for a crisp, print-ready GST invoice layout,
with a pure-Python fallback PDF writer so invoice lock flows never fail
even in minimal local environments.
"""

from __future__ import annotations

import io
from decimal import Decimal
from typing import Any

from models import Invoice, Studio, TaxType


def _fmt_inr(val: Decimal | str | int) -> str:
    d = Decimal(str(val)).quantize(Decimal("0.01"))
    return f"INR {d:,.2f}"


def _build_reportlab_pdf(studio: Studio, invoice: Invoice) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"GST {invoice.doc_type.value} {invoice.invoice_number}",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "InvTitle",
        parent=styles["Heading1"],
        fontSize=15,
        textColor=colors.HexColor("#111827"),
        spaceAfter=2,
    )
    sub_style = ParagraphStyle(
        "InvSub",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#374151"),
    )
    cell_style = ParagraphStyle(
        "Cell",
        parent=styles["Normal"],
        fontSize=7.8,
        leading=10,
        textColor=colors.HexColor("#111827"),
    )

    story: list[Any] = []
    doc_heading = (
        "TAX INVOICE (FINAL LOCKED APPROVAL)"
        if invoice.doc_type.value == "INVOICE"
        else "PROFORMA INVOICE (FINAL LOCKED APPROVAL)"
    )

    story.append(Paragraph(studio.legal_name, title_style))
    story.append(
        Paragraph(
            f"{studio.address}<br/>"
            f"<b>Studio GSTIN:</b> {studio.gstin} &nbsp;|&nbsp; "
            f"<b>State Code:</b> {studio.state_code} &nbsp;|&nbsp; "
            f"<b>Phone:</b> {studio.phone or '-'}",
            sub_style,
        )
    )
    story.append(Spacer(1, 5 * mm))

    meta_table = Table(
        [
            [
                Paragraph(f"<b>{doc_heading}</b>", cell_style),
                Paragraph(f"<b>Invoice No:</b> {invoice.invoice_number}", cell_style),
            ],
            [
                Paragraph(f"<b>Client:</b> {invoice.client_name}", cell_style),
                Paragraph(f"<b>Financial Year:</b> {invoice.financial_year}", cell_style),
            ],
            [
                Paragraph(
                    f"<b>Client GSTIN:</b> {invoice.client_gstin or 'Unregistered (B2C)'}",
                    cell_style,
                ),
                Paragraph(
                    f"<b>Issued At (UTC):</b> {invoice.issued_at.strftime('%d-%b-%Y %H:%M')}",
                    cell_style,
                ),
            ],
            [
                Paragraph(f"<b>Place of Supply:</b> {invoice.place_of_supply}", cell_style),
                Paragraph(
                    f"<b>GST Regime:</b> {'Intra-State (CGST + SGST)' if invoice.tax_type == TaxType.CGST_SGST else 'Inter-State (IGST)'}",
                    cell_style,
                ),
            ],
        ],
        colWidths=[105 * mm, 77 * mm],
    )
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F3F4F6")),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#D1D5DB")),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E5E7EB")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 5 * mm))

    # Line items table
    rows = [
        [
            Paragraph("<b>#</b>", cell_style),
            Paragraph("<b>Room & Scope Description</b>", cell_style),
            Paragraph("<b>SAC/HSN</b>", cell_style),
            Paragraph("<b>Unit</b>", cell_style),
            Paragraph("<b>Qty</b>", cell_style),
            Paragraph("<b>Rate</b>", cell_style),
            Paragraph("<b>Taxable (INR)</b>", cell_style),
        ]
    ]
    for idx, item in enumerate(invoice.line_items_snapshot, start=1):
        rows.append(
            [
                Paragraph(str(idx), cell_style),
                Paragraph(
                    f"<b>{item.get('room_name', '-')}</b> — {item.get('slot_category', '')}: "
                    f"{item.get('option_label', '')}",
                    cell_style,
                ),
                Paragraph(str(item.get("sac_hsn_code", "995479")), cell_style),
                Paragraph(str(item.get("unit_type", "")), cell_style),
                Paragraph(str(item.get("qty", "1.00")), cell_style),
                Paragraph(_fmt_inr(item.get("rate", "0.00")), cell_style),
                Paragraph(_fmt_inr(item.get("line_total", "0.00")), cell_style),
            ]
        )

    items_table = Table(
        rows,
        colWidths=[8 * mm, 72 * mm, 18 * mm, 16 * mm, 14 * mm, 25 * mm, 29 * mm],
        repeatRows=1,
    )
    items_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F2937")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F9FAFB")]),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#9CA3AF")),
                ("INNERGRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#E5E7EB")),
                ("ALIGN", (4, 1), (-1, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(items_table)
    story.append(Spacer(1, 5 * mm))

    # Tax summary table
    summary_rows = [
        ["Taxable Subtotal", _fmt_inr(invoice.taxable_amount)],
    ]
    if invoice.tax_type == TaxType.CGST_SGST:
        summary_rows.append(["CGST (Intra-State)", _fmt_inr(invoice.cgst_amount)])
        summary_rows.append(["SGST (Intra-State)", _fmt_inr(invoice.sgst_amount)])
    else:
        summary_rows.append(["IGST (Inter-State)", _fmt_inr(invoice.igst_amount)])
    summary_rows.append(["Total GST", _fmt_inr(invoice.gst_total)])
    summary_rows.append(["GRAND TOTAL (INR)", _fmt_inr(invoice.grand_total)])

    summary_table = Table(summary_rows, colWidths=[122 * mm, 60 * mm])
    summary_table.setStyle(
        TableStyle(
            [
                ("ALIGN", (0, 0), (0, -1), "RIGHT"),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#ECFDF5")),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#9CA3AF")),
                ("INNERGRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#E5E7EB")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(summary_table)
    story.append(Spacer(1, 6 * mm))
    story.append(
        Paragraph(
            "<b>Immutability Notice:</b> This version has been OTP-verified and hard-locked "
            "(FINAL_LOCKED). Any subsequent material or dimensional changes require a paid "
            "revision clone (v2+).",
            sub_style,
        )
    )

    doc.build(story)
    return buffer.getvalue()


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_minimal_fallback_pdf(studio: Studio, invoice: Invoice) -> bytes:
    """Zero-dependency valid PDF 1.4 fallback if reportlab is not installed yet."""
    lines = [
        f"{studio.legal_name} | GSTIN: {studio.gstin} | State: {studio.state_code}",
        f"{invoice.doc_type.value} NO: {invoice.invoice_number} (FY {invoice.financial_year})",
        f"Client: {invoice.client_name} | Place of Supply: {invoice.place_of_supply}",
        f"Tax Regime: {invoice.tax_type.value} | Client GSTIN: {invoice.client_gstin or 'B2C Unregistered'}",
        "-" * 82,
    ]
    for idx, item in enumerate(invoice.line_items_snapshot, start=1):
        lines.append(
            f"{idx}. {item.get('room_name')} [{item.get('slot_category')}] "
            f"{item.get('option_label')} | SAC {item.get('sac_hsn_code')} | "
            f"{item.get('qty')} {item.get('unit_type')} x {item.get('rate')} = INR {item.get('line_total')}"
        )
    lines.extend(
        [
            "-" * 82,
            f"Taxable Subtotal : {_fmt_inr(invoice.taxable_amount)}",
            f"CGST             : {_fmt_inr(invoice.cgst_amount)}",
            f"SGST             : {_fmt_inr(invoice.sgst_amount)}",
            f"IGST             : {_fmt_inr(invoice.igst_amount)}",
            f"Total GST        : {_fmt_inr(invoice.gst_total)}",
            f"GRAND TOTAL      : {_fmt_inr(invoice.grand_total)}",
            "Status: FINAL_LOCKED (OTP Verified) - Subsequent changes require Paid Revision v2+.",
        ]
    )

    stream_cmds = ["BT", "/F1 9 Tf", "40 790 Td", "13 TL"]
    for idx, line in enumerate(lines[:54]):
        safe = _escape_pdf_text(line[:110])
        if idx == 0:
            stream_cmds.append(f"({safe}) Tj")
        else:
            stream_cmds.append(f"T* ({safe}) Tj")
    stream_cmds.append("ET")
    stream_bytes = "\n".join(stream_cmds).encode("latin-1", errors="replace")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n",
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        f"5 0 obj << /Length {len(stream_bytes)} >> stream\n".encode("ascii")
        + stream_bytes
        + b"\nendstream endobj\n",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    pdf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    pdf.extend(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(pdf)


def generate_gst_invoice_pdf(studio: Studio, invoice: Invoice) -> bytes:
    """Render Indian GST Proforma/Tax Invoice PDF bytes."""
    try:
        return _build_reportlab_pdf(studio, invoice)
    except ImportError:
        return _build_minimal_fallback_pdf(studio, invoice)
