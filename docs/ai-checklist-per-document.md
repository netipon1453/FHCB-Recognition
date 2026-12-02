# What to check in each document (each uploaded PDF or image)

For every file the applicant uploads, this lists what the system should check. Each line is marked:

- **Done** = the system already checks it today (code in `supabase/functions/ai-review`).
- **Add** = the AI can read it, but a field and a check still have to be added.
- **Manual** = needs a person (a signature, a stamp, a judgement about content); the report leaves it for the reviewer.

The checks for every file, whatever it is: it is the kind of document asked for (**Done**), it is readable and complete, not a scan cut off or a few pages of a long file (**Done**: a partly read file is flagged), the text does not give orders to the AI (**Done**), and the same file is not uploaded in two slots (**Done**, from file names; **Add**: by file content).

## Form 1

**Organisation logo** (PNG or JPEG)
- Is an image of a logo, not blank or a screenshot. **Done** (type only)
- Shows the organisation's name as typed in Form 1. **Add** (read the image with the vision model)

## Form 2

**Registration certificate**
- It is a certificate of incorporation, trade or company registration, or a registry extract; a lease, office-service contract, VAT letter or deed receipt is refused. **Done**
- Registered name equals Form 2. **Done** (problem)
- Registration number equals Form 2. **Done** (problem)
- Registering authority and registration date equal Form 2. **Done** (attention)
- Not expired. **Done** (problem)
- In English, or with a certified English translation. **Add**
- The legal form (S.r.l., GmbH, Ltd) fits the organisation type chosen in Form 1. **Add**
- The same name and number appear in the quality manual and the other documents. **Done** for two registration documents; **Add** for the quality manual (needs a "registration number quoted" field)
- Signed and sealed by the registry. **Manual**

## Form 3

**Example audit report**
- Audit date and auditor's name present. **Done**
- At least one finding or observation is recorded. **Done**
- The audit date is within the period the audit frequency in Form 3 implies. **Done**
- The audited organisation is the applicant. **Add**

**International standards accreditation** and **recognition from other countries** (optional uploads)
- Is an accreditation or recognition letter. **Done** (type only)
- Issued to the applicant's own legal entity, not a sister company. **Done** (reference report finding: letters issued to the Swiss entity, not the Italian one)
- Not expired; issuing body named. **Done**
- A recognition claimed on the sample certificates (for example JAKIM) has its letter. **Add** (cross-check) / **Manual**

**Proof for each certified company and abattoir** (halal certificates)
- Issuer, holder, certificate number, valid from, valid to. **Done**
- Not expired. **Done** (problem)
- The holder is the company named in that row of the form. **Add**

## Form 4

**Procedures and standards:** standards and guidelines, certification process, FHCB halal processes, terms and conditions, approval procedure (SOP), logo guidelines, surveillance procedure, internal audit samples. The same checks for all of them:
- Document number present. **Done**
- Header revision equals the latest row of the revision history. **Done**
- Header effective date equals the date of the latest revision. **Done**
- "Approved by" holds a person's name, not an empty block or a job title. **Done**
- Mentions halal; has steps, rules or responsibilities, not only a cover or contents. **Done**
- The document number is not used by another file. **Done**
- Every document of the body carries the same effective date (one that stands out is flagged). **Done**
- The prepared, reviewed and approved blocks are signed. **Manual** (the text shows names, not signatures)
- The organisation named in the document is the applicant, not a sister company. **Add**
- The two halal standards (meat and poultry; processed food) are two different documents, not one file twice. **Add**

**Certification process (SOP) only**
- Covers application, audit, decision, certificate issue and surveillance. **Manual** (a judgement about content)
- The decision committee it describes meets the body's own rule (for example at least three technical experts, two of them Shariah experts), and the organisation chart agrees. **Manual**

**Quality manual** (uploaded in the certification process slot)
- The registration number it quotes equals the registration certificate. **Done**
- The committees it describes equal the organisation chart. **Manual**
- States the legal form correctly (not "non-profit" for a company). **Manual**

## Form 5

**Sample client application form**
- Title and document number present. **Done** (title only); **Add** number and revision
- Has the fields a client must fill (name, address, products, scope). **Add**

**Official halal certificate** (sample)
- Issuer, holder, certificate number, valid from, valid to. **Done**
- Not expired. **Done**
- The issuer is the applicant body. **Done**
- The country or town of issue fits the applicant's country (reference: certificates of an Italian body dated in a Swiss town). **Add**
- Gregorian and Hijri dates correspond (reference: the same Hijri date for two different Gregorian dates). **Done** (computed in code)
- The same client has the same address, spelt the same way, on every sample. **Add**
- A signature and a seal are present. **Manual**
- The recognitions printed in the footer have letters behind them. **Add** / **Manual**

**Official halal logo** (PNG or JPEG)
- At least 300 × 300 pixels. **Done** (read from the image header)
- Is the logo of the applicant. **Add** (vision)

**Organisation chart, statute, constitution**
- Is such a document. **Done**
- Lists the president, overall in-charge, advisory board, auditors and committees. **Add**
- Every person named on it is in Form 6 (reference: seven committee members and one auditor named but not documented). **Done** (names compared with Form 6; committee members have no slot, so they are reported as not listed)

**Statutory declaration, certificate registration document, proof of billing** (optional)
- Is that kind of document. **Done** (type only)
- Dated and signed; the billing address equals the registered address in Form 2. **Add**

## Form 6 — six files for every person

| File | Check |
|---|---|
| **Photo** (image) | A photograph of one person. **Done** (type only) |
| **Appointment letter** | Name equals the person declared. **Done**. Role equals the position typed. **Done**. Dated; the appointing body is the applicant. **Add**. Signed. **Manual** |
| **Job description** | Names the person or the position, and the position equals the one declared. **Add** |
| **Educational certificate(s)** | Name equals the person. **Done**. The best degree across the person's certificates reaches the qualification declared (a diploma in place of a claimed Ph.D. is flagged). **Done** |
| **Training certificate(s)** | Name equals the person. **Done**. Course is a halal auditing or relevant course; date is recent; the issuing employer is the applicant, not another entity. **Add** |
| **TAS 8400-2025 certificate** | Name equals the person; not expired. **Done** (name); **Add** (validity) |

Across the six files of one person: the same name spelling in all of them (**Add**), and a person who holds two roles is flagged (**Done**, from Form 6).
Across Form 6: every group that needs people has at least one (**Done**), and every person has all six files (**Done**, from the uploads).

**Signature image** (authorised signatory)
- Is a handwritten signature. **Done** (type only)
- Belongs to the named signatory. **Manual**

## What the AI cannot decide (always the reviewer)
Signatures, stamps and seals; whether a procedure really covers what a certification body must cover; whether governance is impartial (the same person reviewing and approving, an auditor hearing appeals against his own audits, relatives on the impartiality committee); and the weight given to each finding in the score.
