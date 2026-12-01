# SRCA INTEX Project

## Database ERD

This is a simplified, executive-friendly view of the proposed SRCA database, based on the revised database tables. The diagram summarizes key relationships; link tables and some technical tables are omitted. Required and optional relationships should be confirmed before implementation.

[Open the editable ERD in FigJam](https://www.figma.com/board/AqiaJGVZUu4yVLZi1XaLpC/SRCA-Database-%E2%80%94-Executive-ERD)

> Team note: Please keep the ERD in the README. Feel free to move this section within the file wherever it best fits.

```mermaid
erDiagram
    PILLAR ||--o{ PROJECT : guides
    BUSINESS o|--o{ PROJECT : "associated with"
    PILLAR }o--o{ INQUIRY : "selected in"
    STAFF o|--o{ INQUIRY : "assigned to"
    PROJECT ||--o{ FIELD_ENTRY : has
    STAFF o|--o{ FIELD_ENTRY : records
    FIELD_ENTRY ||--o{ FIELD_RESULT : contains
    FIELD_ENTRY }o--o{ STORY : documents
    FIELD_ENTRY }o--o{ PHOTO : documents
    PROJECT }o--o{ STORY : features
    PROJECT }o--o{ PHOTO : features
    STORY o|--o{ CONSENT : "has records"
    PHOTO o|--o{ CONSENT : "has records"
    PAGE o|--o{ WEBSITE_CONTENT : contains
    PROJECT o|--o{ WEBSITE_CONTENT : "referenced by"
    BUSINESS o|--o{ WEBSITE_CONTENT : "referenced by"
    STORY o|--o{ WEBSITE_CONTENT : "referenced by"
    PHOTO o|--o{ WEBSITE_CONTENT : "referenced by"
```

Each consent record applies to either a story or a photo. The complete design and decisions are in the SRCA Database Revised Tables workbook. This overview does not replace the detailed ERD with fields and types required for the database deliverable.
