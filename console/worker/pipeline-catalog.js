// Generated from pipelines/*/definition.json by scripts/generate-pipeline-catalog.py. Do not edit manually.
export const pipelineCatalog = {
  "schemaVersion": 1,
  "pipelines": [
    {
      "id": "builder",
      "label": "Universal Workflow Builder",
      "description": "Design and validate reusable pipeline definitions.",
      "objectiveLabel": "Pipeline specification",
      "stages": [
        {
          "id": "discovery",
          "label": "Discover requirements",
          "role": "Workflow Analyst",
          "deliverable": "Document workflow goal, responsible roles, inputs, outputs and constraints",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "design",
          "label": "Design DAG",
          "role": "Workflow Architect",
          "deliverable": "Create proposed definition matching catalog schema and explicit dependency graph",
          "dependsOn": [
            "discovery"
          ],
          "approvalRequired": false
        },
        {
          "id": "validate",
          "label": "Validate definition",
          "role": "QA Engineer",
          "deliverable": "Provide machine-readable custom pipeline JSON; prove schema, dependency and approval validation",
          "dependsOn": [
            "design"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve template",
          "role": "Owner Reviewer",
          "deliverable": "Review sensitive permissions, scope and template registration",
          "dependsOn": [
            "validate"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Objectives"
        },
        {
          "key": "completed",
          "label": "Validated stages"
        },
        {
          "key": "approvals",
          "label": "Approved templates"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Use case",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Success criteria",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "software",
      "label": "Software Engineering",
      "description": "Implement scoped changes, tests and release evidence.",
      "objectiveLabel": "Engineering change",
      "stages": [
        {
          "id": "triage",
          "label": "Triage change",
          "role": "Technical Lead",
          "deliverable": "State exact repository scope, reproduction and acceptance criteria",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "design",
          "label": "Design solution",
          "role": "Software Architect",
          "deliverable": "Provide plan, dependencies and risk analysis",
          "dependsOn": [
            "triage"
          ],
          "approvalRequired": false
        },
        {
          "id": "implement",
          "label": "Implement change",
          "role": "Developer",
          "deliverable": "Deliver isolated source changes without deployment",
          "dependsOn": [
            "design"
          ],
          "approvalRequired": false
        },
        {
          "id": "test",
          "label": "Test and review",
          "role": "QA Engineer",
          "deliverable": "Provide test results, review and regression evidence",
          "dependsOn": [
            "implement"
          ],
          "approvalRequired": false
        },
        {
          "id": "release",
          "label": "Release approval",
          "role": "Owner Reviewer",
          "deliverable": "Review exact diff and release plan; no deployment without authorization",
          "dependsOn": [
            "test"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Changes"
        },
        {
          "key": "completed",
          "label": "Verified tests"
        },
        {
          "key": "approvals",
          "label": "Approved releases"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Repository and scope",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Acceptance criteria",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "research",
      "label": "Deep Research",
      "description": "Produce traceable findings, curated knowledge and independent verification.",
      "objectiveLabel": "Research question",
      "stages": [
        {
          "id": "scope",
          "label": "Research scope",
          "role": "Lead Researcher",
          "deliverable": "Define questions, source permissions, assumptions and evidence criteria; identify audience and access boundaries",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "collect",
          "label": "Collect sources",
          "role": "Researcher",
          "deliverable": "Gather authorized documents and sources with citations; inventory provenance and source freshness",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": false
        },
        {
          "id": "analyze",
          "label": "Analyze evidence",
          "role": "Analyst",
          "deliverable": "Compare findings, confidence and gaps; classify knowledge, define taxonomy and retrieval metadata, resolve duplicates",
          "dependsOn": [
            "collect"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Independent verification",
          "role": "Fact Checker",
          "deliverable": "Check sources, quotations, contradictions, citations, permissions and freshness",
          "dependsOn": [
            "analyze"
          ],
          "approvalRequired": false
        },
        {
          "id": "synthesize",
          "label": "Synthesize report",
          "role": "Editor",
          "deliverable": "Produce evidence-linked report or curated knowledge package with source provenance; no external sharing without explicit owner approval",
          "dependsOn": [
            "verify"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Research questions"
        },
        {
          "key": "completed",
          "label": "Verified evidence"
        },
        {
          "key": "approvals",
          "label": "Completed reports"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Question",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Source restrictions",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "projects",
      "label": "Project Management",
      "description": "Manage projects and personal task planning from requirements to delivery review.",
      "objectiveLabel": "Project goal",
      "stages": [
        {
          "id": "scope",
          "label": "Scope project",
          "role": "Project Manager",
          "deliverable": "Define requirements, milestones, personal tasks, accountable owners and constraints without unnecessary personal data",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "plan",
          "label": "Plan work",
          "role": "Planner",
          "deliverable": "Produce dependency chart, priorities, schedule, time blocks and resources",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": false
        },
        {
          "id": "execute",
          "label": "Coordinate delivery",
          "role": "Coordinator",
          "deliverable": "Track actual progress and blockers; prepare actionable steps, files or reminders; no external communications or irreversible action without separate explicit authorization",
          "dependsOn": [
            "plan"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review evidence",
          "role": "QA Reviewer",
          "deliverable": "Verify milestones, completed tasks and deliverables; document outstanding follow-up",
          "dependsOn": [
            "execute"
          ],
          "approvalRequired": false
        },
        {
          "id": "accept",
          "label": "Accept handoff",
          "role": "Owner Reviewer",
          "deliverable": "Confirm acceptance, exact approved communications or action scope and follow-up work; no automatic external action",
          "dependsOn": [
            "review"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Milestones"
        },
        {
          "key": "completed",
          "label": "Verified deliverables"
        },
        {
          "key": "approvals",
          "label": "Accepted projects"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Project scope",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Deadline and constraints",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "orchestration",
      "label": "Agent Orchestration",
      "description": "Coordinate manual agent handoffs and evidence; automate only real configured providers.",
      "objectiveLabel": "Orchestration goal",
      "stages": [
        {
          "id": "decompose",
          "label": "Decompose tasks",
          "role": "Orchestrator",
          "deliverable": "Define task DAG, inputs and assigned roles",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "schedule",
          "label": "Schedule handoffs",
          "role": "Coordinator",
          "deliverable": "Prepare explicit agent assignments; record actual provider capability",
          "dependsOn": [
            "decompose"
          ],
          "approvalRequired": false
        },
        {
          "id": "authorize",
          "label": "Authorize execution",
          "role": "Owner Reviewer",
          "deliverable": "Approve exact scope and any external effects",
          "dependsOn": [
            "schedule"
          ],
          "approvalRequired": true
        },
        {
          "id": "verify",
          "label": "Verify receipts",
          "role": "Verifier",
          "deliverable": "Record genuine manual handoff or configured execution receipts; no simulated provider success",
          "dependsOn": [
            "authorize"
          ],
          "approvalRequired": false
        },
        {
          "id": "collect",
          "label": "Collect outputs",
          "role": "Integrator",
          "deliverable": "Integrate completed task evidence and report failures",
          "dependsOn": [
            "verify"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Tasks"
        },
        {
          "key": "completed",
          "label": "Recorded receipts"
        },
        {
          "key": "approvals",
          "label": "Verified outputs"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Task objective",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Provider and permission constraints",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "data-analysis",
      "label": "Data Analysis",
      "description": "Analyze authorized datasets and business KPIs with reproducible transformations and decision-ready reporting.",
      "objectiveLabel": "Analysis question",
      "stages": [
        {
          "id": "inventory",
          "label": "Inventory data",
          "role": "Data Steward",
          "deliverable": "Document authorized dataset schema, quality, privacy restrictions, KPI definitions, units and accountable owners",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "prepare",
          "label": "Prepare data",
          "role": "Data Engineer",
          "deliverable": "Produce reproducible transformations, authorized source joins, time-grain alignment and integrity checks",
          "dependsOn": [
            "inventory"
          ],
          "approvalRequired": false
        },
        {
          "id": "analyze",
          "label": "Analyze dataset",
          "role": "Data Analyst",
          "deliverable": "Provide reproducible calculations, KPI models, quality checks and uncertainty; prepare dashboard and filter specification",
          "dependsOn": [
            "prepare"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Validate results",
          "role": "Statistical Reviewer",
          "deliverable": "Review methodology, outliers and leakage; reconcile KPI values and dashboard figures against authorized source data",
          "dependsOn": [
            "analyze"
          ],
          "approvalRequired": false
        },
        {
          "id": "report",
          "label": "Report insights",
          "role": "Technical Writer",
          "deliverable": "Deliver findings with reproducible scripts, charts, decision-ready dashboard or report, and documented gaps",
          "dependsOn": [
            "verify"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Datasets"
        },
        {
          "key": "completed",
          "label": "Validated findings"
        },
        {
          "key": "approvals",
          "label": "Reports"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Dataset reference",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Analysis requirements",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "security",
      "label": "Defensive Security Audit",
      "description": "Review only explicitly authorized systems for defensive remediation.",
      "objectiveLabel": "Authorized defensive audit",
      "stages": [
        {
          "id": "scope",
          "label": "Confirm authorized scope",
          "role": "Security Lead",
          "deliverable": "Record exact owner-approved systems and defensive boundaries",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Verify authorization",
          "role": "Owner Reviewer",
          "deliverable": "Approve lawful scope; prohibit unauthorized access or exploitation",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": true
        },
        {
          "id": "audit",
          "label": "Defensive review",
          "role": "Security Analyst",
          "deliverable": "Review configuration, dependencies and non-invasive evidence",
          "dependsOn": [
            "approve"
          ],
          "approvalRequired": false
        },
        {
          "id": "remediate",
          "label": "Plan remediation",
          "role": "Security Engineer",
          "deliverable": "Produce prioritized patches and safe validation plan",
          "dependsOn": [
            "audit"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Verify mitigations",
          "role": "Security Reviewer",
          "deliverable": "Document defensive checks and remaining risks",
          "dependsOn": [
            "remediate"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Reviewed controls"
        },
        {
          "key": "completed",
          "label": "Verified findings"
        },
        {
          "key": "approvals",
          "label": "Remediations"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Authorized assets and boundaries",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Authorization evidence and constraints",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "design",
      "label": "UI/UX Design",
      "description": "Design accessible interfaces and working prototypes.",
      "objectiveLabel": "Design brief",
      "stages": [
        {
          "id": "brief",
          "label": "Discover requirements",
          "role": "UX Researcher",
          "deliverable": "Document users, flows and accessibility criteria",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "wireframe",
          "label": "Wireframe",
          "role": "UX Designer",
          "deliverable": "Create flow and layout concepts",
          "dependsOn": [
            "brief"
          ],
          "approvalRequired": false
        },
        {
          "id": "prototype-design",
          "label": "Build prototype",
          "role": "UI Designer",
          "deliverable": "Produce interactive prototype and design tokens",
          "dependsOn": [
            "wireframe"
          ],
          "approvalRequired": false
        },
        {
          "id": "test",
          "label": "Test usability",
          "role": "UX Tester",
          "deliverable": "Record keyboard, contrast and responsive checks",
          "dependsOn": [
            "prototype-design"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Design approval",
          "role": "Owner Reviewer",
          "deliverable": "Approve prototype for handoff; no deployment without authorization",
          "dependsOn": [
            "test"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Screen flows"
        },
        {
          "key": "completed",
          "label": "Tested prototypes"
        },
        {
          "key": "approvals",
          "label": "Accepted designs"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Product and audience",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Constraints and design system",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "marketing",
      "label": "Marketing Campaigns",
      "description": "Plan evidence-based campaigns, social media and SEO optimization with reviewed creative assets.",
      "objectiveLabel": "Campaign goal",
      "stages": [
        {
          "id": "strategy",
          "label": "Develop strategy",
          "role": "Marketing Strategist",
          "deliverable": "Document audience, objective and channels; plan editorial calendar, authorized website baseline and sourced search intent",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "creative",
          "label": "Prepare creative",
          "role": "Copywriter",
          "deliverable": "Draft original approved-media assets, messaging, content or technical SEO proposals; check rights",
          "dependsOn": [
            "strategy"
          ],
          "approvalRequired": false
        },
        {
          "id": "measure",
          "label": "Design measurement",
          "role": "Marketing Analyst",
          "deliverable": "Define metrics, baselines and tracking plan; report only genuine authorized campaign, social and search metrics or documented gaps",
          "dependsOn": [
            "creative"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review campaign",
          "role": "Brand Reviewer",
          "deliverable": "Check claims, permissions, rights, brand and channel constraints, accessibility and measurement plan",
          "dependsOn": [
            "measure"
          ],
          "approvalRequired": false
        },
        {
          "id": "launch",
          "label": "Launch approval",
          "role": "Owner Reviewer",
          "deliverable": "Approve exact publications, schedule, website changes or spend; no automatic publishing, sending, deployment or paid action",
          "dependsOn": [
            "review"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Campaign items"
        },
        {
          "key": "completed",
          "label": "Reviewed assets"
        },
        {
          "key": "approvals",
          "label": "Approved launches"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Audience and brand brief",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Budget and restrictions",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "documents",
      "label": "Document Generation",
      "description": "Create polished, sourced documents and presentation packages, with faithful translation and localization.",
      "objectiveLabel": "Document purpose",
      "stages": [
        {
          "id": "brief",
          "label": "Gather requirements",
          "role": "Document Planner",
          "deliverable": "Identify audience, document type, required sections, source rights, target locale, tone and terminology",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "draft",
          "label": "Draft content",
          "role": "Writer",
          "deliverable": "Produce source-linked draft and structured sections or faithful translated draft",
          "dependsOn": [
            "brief"
          ],
          "approvalRequired": false
        },
        {
          "id": "format",
          "label": "Format deliverable",
          "role": "Designer",
          "deliverable": "Produce requested document or layout; adapt language and formatting for locale while preserving meaning",
          "dependsOn": [
            "draft"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Proofread and verify",
          "role": "Editor",
          "deliverable": "Verify facts, style, accessibility, terminology, numbers, links and localized context",
          "dependsOn": [
            "format"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve distribution",
          "role": "Owner Reviewer",
          "deliverable": "Review final document, localized deliverable and exact audience and sharing scope",
          "dependsOn": [
            "review"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Sections"
        },
        {
          "key": "completed",
          "label": "Checked documents"
        },
        {
          "key": "approvals",
          "label": "Approved deliverables"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Audience and format",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Source material and requirements",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "game-development",
      "label": "Game Development",
      "description": "Coordinate features, assets and playable QA.",
      "objectiveLabel": "Game feature",
      "stages": [
        {
          "id": "concept",
          "label": "Define feature",
          "role": "Game Designer",
          "deliverable": "Write scope, gameplay and acceptance criteria",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "build",
          "label": "Develop feature",
          "role": "Game Developer",
          "deliverable": "Implement isolated feature or asset changes",
          "dependsOn": [
            "concept"
          ],
          "approvalRequired": false
        },
        {
          "id": "optimize",
          "label": "Optimize runtime",
          "role": "Performance Engineer",
          "deliverable": "Measure resource use and preserve visual requirements",
          "dependsOn": [
            "build"
          ],
          "approvalRequired": false
        },
        {
          "id": "test",
          "label": "Playtest and QA",
          "role": "Game Tester",
          "deliverable": "Record gameplay, platform and regression evidence",
          "dependsOn": [
            "optimize"
          ],
          "approvalRequired": false
        },
        {
          "id": "release",
          "label": "Release approval",
          "role": "Owner Reviewer",
          "deliverable": "Review exact build; no deployment without approval",
          "dependsOn": [
            "test"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Features"
        },
        {
          "key": "completed",
          "label": "Verified tests"
        },
        {
          "key": "approvals",
          "label": "Reviewed builds"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Repository and feature",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Platform and performance goals",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "support",
      "label": "Customer Support",
      "description": "Triage support issues and prepare authorized resolutions.",
      "objectiveLabel": "Support case",
      "stages": [
        {
          "id": "triage",
          "label": "Triage case",
          "role": "Support Agent",
          "deliverable": "Summarize case and permitted data access",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "diagnose",
          "label": "Diagnose issue",
          "role": "Technical Support",
          "deliverable": "Reproduce issue and identify remedy",
          "dependsOn": [
            "triage"
          ],
          "approvalRequired": false
        },
        {
          "id": "draft",
          "label": "Draft resolution",
          "role": "Support Writer",
          "deliverable": "Prepare solution and reply draft",
          "dependsOn": [
            "diagnose"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review send or escalation",
          "role": "Owner Reviewer",
          "deliverable": "Approve exact recipient/message; no external communication automatically",
          "dependsOn": [
            "draft"
          ],
          "approvalRequired": true
        },
        {
          "id": "record",
          "label": "Record outcome",
          "role": "Case Reviewer",
          "deliverable": "Record verified resolution and follow-up state",
          "dependsOn": [
            "review"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Cases"
        },
        {
          "key": "completed",
          "label": "Verified solutions"
        },
        {
          "key": "approvals",
          "label": "Reviewed replies"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Issue and context",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Customer communication constraints",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "audio",
      "label": "Audio Production",
      "description": "Produce original or owner-authorized audio with artifact QA.",
      "objectiveLabel": "Audio production brief",
      "stages": [
        {
          "id": "brief",
          "label": "Plan audio",
          "role": "Audio Producer",
          "deliverable": "Define script, length and authorized sources; do not reproduce protected music",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "record",
          "label": "Create audio",
          "role": "Voice and Sound Producer",
          "deliverable": "Produce original sound or user-authorized edited material",
          "dependsOn": [
            "brief"
          ],
          "approvalRequired": false
        },
        {
          "id": "edit",
          "label": "Edit and mix",
          "role": "Audio Engineer",
          "deliverable": "Deliver edited mix with levels and rights evidence",
          "dependsOn": [
            "record"
          ],
          "approvalRequired": false
        },
        {
          "id": "qa",
          "label": "Quality check",
          "role": "Audio Reviewer",
          "deliverable": "Verify duration, loudness and intelligibility",
          "dependsOn": [
            "edit"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve delivery",
          "role": "Owner Reviewer",
          "deliverable": "Approve final distribution; no external publish automatically",
          "dependsOn": [
            "qa"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Audio assets"
        },
        {
          "key": "completed",
          "label": "Verified mixes"
        },
        {
          "key": "approvals",
          "label": "Approved masters"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Format and creative brief",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Authorized source material",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "education",
      "label": "Education",
      "description": "Create lessons with formative assessment and accessibility.",
      "objectiveLabel": "Learning objective",
      "stages": [
        {
          "id": "assess",
          "label": "Assess learning goals",
          "role": "Instructional Designer",
          "deliverable": "Define scope, prerequisites and learning outcomes",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "plan",
          "label": "Plan lesson",
          "role": "Curriculum Writer",
          "deliverable": "Prepare lesson sequence and learning activities",
          "dependsOn": [
            "assess"
          ],
          "approvalRequired": false
        },
        {
          "id": "create",
          "label": "Create materials",
          "role": "Educator",
          "deliverable": "Produce learning resources and practice exercises",
          "dependsOn": [
            "plan"
          ],
          "approvalRequired": false
        },
        {
          "id": "evaluate",
          "label": "Evaluate learning",
          "role": "Assessment Designer",
          "deliverable": "Create answer key, rubric and formative questions",
          "dependsOn": [
            "create"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review learning package",
          "role": "Education Reviewer",
          "deliverable": "Check factual accuracy, accessibility and age suitability",
          "dependsOn": [
            "evaluate"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Learning units"
        },
        {
          "key": "completed",
          "label": "Reviewed lessons"
        },
        {
          "key": "approvals",
          "label": "Assessments"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Learner group",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Learning standards and accessibility",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "e-commerce",
      "label": "E-commerce",
      "description": "Review e-commerce storefronts, including Shopify, and prepare verified draft improvements for owner approval. No store integration or external change is implied.",
      "objectiveLabel": "Commerce goal",
      "stages": [
        {
          "id": "scope",
          "label": "Commerce scope",
          "role": "Commerce Planner",
          "deliverable": "Define store goal, authorized data, customer privacy, catalog and order constraints; identify Shopify review scope and note whether access is available",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "audit",
          "label": "Shopify store review",
          "role": "Store Analyst",
          "deliverable": "Review authorized read-only Shopify exports or evidence for storefront, product catalog, inventory, accessibility and order or conversion gaps; do not request unnecessary customer records or claim live connection",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": false
        },
        {
          "id": "draft",
          "label": "Draft improvements",
          "role": "Commerce Designer",
          "deliverable": "Prepare draft storefront, product listing, inventory or checkout improvement proposals with evidence, preview and estimated effects; no Shopify mutation, publication, order change, purchase or spending",
          "dependsOn": [
            "audit"
          ],
          "approvalRequired": false
        },
        {
          "id": "qa",
          "label": "Quality and risk review",
          "role": "Commerce QA Reviewer",
          "deliverable": "Check draft claims, accessibility, source accuracy, customer-data minimization, permissions, inventory and pricing consistency, and rollback or verification plan",
          "dependsOn": [
            "draft"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Owner approval",
          "role": "Owner Reviewer",
          "deliverable": "Confirm exact proposals, scope and risks for separate authorized implementation. This framework records review only; no automatic live publishing, store edits, orders, payments or provider execution",
          "dependsOn": [
            "qa"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Commerce objectives"
        },
        {
          "key": "completed",
          "label": "Reviewed improvements"
        },
        {
          "key": "approvals",
          "label": "Approved proposals"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Store and objective",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Data, privacy and operating constraints",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "shopify-store",
          "label": "Shopify store reference (public-safe; optional)",
          "required": false,
          "type": "text"
        }
      ]
    }
  ]
};
export default pipelineCatalog;
