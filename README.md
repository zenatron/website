### Personal Website

A personal website built to showcase my projects, resume, and blog posts.

### Editing the resume

`src/content/resume/resume.json` is the only place the experience, skills and resume projects are written down. The timeline on `/about`, the jobs on the home page, the search-engine metadata and the PDF at `/resume` are all built from it.

1. Run `bun dev` and open `/downloads/Resume_Phil_Vishnevsky.pdf`.
2. Edit the JSON; the editor completes and checks the fields. Refresh to see the PDF redrawn.
3. Each entry has an `about` sentence for the site and `bullets` for the PDF. `"on": ["pdf"]` or `"on": ["site"]` keeps it to one.
4. The build fails on a missing or misspelled field, and when the PDF runs past one page.

Resume projects are named by slug and take their words from the project's own page. Contact details come from `src/data/site.ts` and `src/lib/links.ts`.

### Copyright Notice

The source code for this website is licensed under the [MIT License](LICENSE).
However, all blog posts, written content, images, and project documentation found on this site are copyright © Phil Vishnevsky, and may not be reproduced, distributed, or used without explicit permission, unless otherwise stated. Many projects or pages may have their own licensing terms, which are noted on their respective page(s) or repositories.

### AI Disclaimer
Some source code or content on this website may have been generated or assisted by AI tools. While I try to ensure the accuracy and quality of all content, please be aware that AI-generated content may contain errors or inaccuracies. If you notice any issues, please feel free to reach out to me for clarification or correction.

### Contact
Please see the most up-to-date contact information on my website: [https://pvi.sh/](https://pvi.sh/)
