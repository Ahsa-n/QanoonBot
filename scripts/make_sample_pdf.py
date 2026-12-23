"""Build web/sample-tenancy-agreement.pdf, a made-up agreement for trying the PDF feature."""
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, PageBreak

OUT = Path(__file__).resolve().parents[1] / "web/sample-tenancy-agreement.pdf"
ss = getSampleStyleSheet()
title = ParagraphStyle("t", parent=ss["Title"], fontName="Times-Bold", fontSize=17)
h = ParagraphStyle("h", parent=ss["Heading3"], fontName="Times-Bold", fontSize=12, spaceBefore=10)
body = ParagraphStyle("b", parent=ss["BodyText"], fontName="Times-Roman", fontSize=11, leading=15.5)
note = ParagraphStyle("n", parent=body, fontSize=9, textColor="#555555")

CLAUSES = [
    ("1. Premises", "The Landlord lets to the Tenant the residential flat No. B-12, second floor, Sample Heights, Block 7, Gulshan-e-Iqbal, Karachi (the Premises), together with one covered parking space, for use as a private residence only."),
    ("2. Term", "This tenancy is for a period of eleven (11) months starting on 1 January 2027 and ending on 30 November 2027. It may be renewed for a further eleven months by written agreement of both parties signed at least one month before it ends."),
    ("3. Rent", "The monthly rent is Rs. 45,000 (forty-five thousand rupees), payable in advance on or before the 5th day of each month by bank transfer to the Landlord's account. If rent is paid after the 10th day of the month, a late fee of Rs. 1,000 for each week of delay shall be payable."),
    ("4. Rent increase", "If the tenancy is renewed, the monthly rent shall increase by ten percent (10%) from the first month of the renewed term."),
    ("5. Security deposit", "The Tenant has paid a security deposit of Rs. 90,000, equal to two months' rent. The Landlord shall return the deposit within thirty (30) days after the Tenant hands back the Premises, after deducting any unpaid rent, unpaid utility bills and the cost of repairing damage beyond normal wear and tear. The Landlord shall give the Tenant a written list of any deductions."),
    ("6. Utilities", "The Tenant shall pay the electricity, gas, water and internet bills for the Premises for the whole term, and shall show the paid bills to the Landlord when asked. Property tax and the building maintenance charge shall be paid by the Landlord."),
    ("7. Repairs", "Minor repairs, such as fixing taps, switches and door locks, are the Tenant's responsibility. Major repairs, including structural defects, roof leakage, main water lines and wiring faults, are the Landlord's responsibility, and the Landlord shall carry them out within fifteen (15) days of being told in writing."),
    ("8. Landlord's entry", "The Landlord or the Landlord's agent may enter the Premises to inspect them or to carry out repairs only after giving the Tenant at least twenty-four (24) hours' notice, and only between 10 a.m. and 7 p.m., except in an emergency such as fire or flooding."),
    ("9. Use and subletting", "The Tenant shall not sublet the Premises or any part of it, or allow anyone other than the Tenant's family to live there, without the Landlord's written permission. The Tenant shall not make structural changes to the Premises."),
    ("10. Ending the tenancy", "Either party may end this tenancy before the term ends by giving the other two (2) months' written notice. If the Tenant leaves without giving notice, the Tenant shall pay two months' rent in place of notice, which may be deducted from the security deposit."),
    ("11. Ending for breach", "If the Tenant fails to pay rent for two consecutive months, or breaks clause 9, the Landlord may end the tenancy by giving fifteen (15) days' written notice, and may apply to the Rent Controller for eviction under the law in force."),
    ("12. Handing back", "When the tenancy ends, the Tenant shall hand back the Premises with all keys in the same condition as received, except for normal wear and tear, and with all utility bills paid up to the date of handing back."),
    ("13. Disputes", "Any dispute under this agreement shall first be settled by discussion between the parties. If it is not settled within thirty (30) days, either party may take it to the Rent Controller or court with jurisdiction in Karachi."),
    ("14. Stamp duty", "This agreement is executed on stamp paper of the required value, and the cost of the stamp paper shall be shared equally by the Landlord and the Tenant."),
]

story = [
    Paragraph("Tenancy Agreement", title),
    Paragraph("SAMPLE DOCUMENT made for trying QanoonBot. The names, address and amounts are made up.", note),
    Spacer(1, 6 * mm),
    Paragraph("This Tenancy Agreement is made at Karachi on 20 December 2026 between <b>Mr. Sample Landlord</b>, "
              "son of Mr. Example, resident of House 4, Street 9, Karachi (the Landlord), and <b>Ms. Sample Tenant</b>, "
              "daughter of Mr. Example, resident of Karachi (the Tenant).", body),
    Spacer(1, 3 * mm),
]
for i, (head, text) in enumerate(CLAUSES):
    if i == 8:
        story.append(PageBreak())
    story += [Paragraph(head, h), Paragraph(text, body)]
story += [
    Spacer(1, 12 * mm),
    Paragraph("Signed by the Landlord: ____________________ &nbsp;&nbsp;&nbsp; Signed by the Tenant: ____________________", body),
    Spacer(1, 6 * mm),
    Paragraph("Witness 1: ____________________ &nbsp;&nbsp;&nbsp; Witness 2: ____________________", body),
]
doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=22 * mm, rightMargin=22 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
                        title="Sample tenancy agreement", author="QanoonBot", creator="", producer="")
doc.build(story)
print(OUT, OUT.stat().st_size)
