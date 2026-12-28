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
      "description": "Produce traceable findings with independent verification.",
      "objectiveLabel": "Research question",
      "stages": [
        {
          "id": "scope",
          "label": "Research scope",
          "role": "Lead Researcher",
          "deliverable": "Define questions, assumptions and evidence criteria",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "collect",
          "label": "Collect sources",
          "role": "Researcher",
          "deliverable": "Gather authorized sources and citations",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": false
        },
        {
          "id": "analyze",
          "label": "Analyze evidence",
          "role": "Analyst",
          "deliverable": "Compare findings, confidence and gaps",
          "dependsOn": [
            "collect"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Independent verification",
          "role": "Fact Checker",
          "deliverable": "Check sources, quotations and contradictions",
          "dependsOn": [
            "analyze"
          ],
          "approvalRequired": false
        },
        {
          "id": "synthesize",
          "label": "Synthesize report",
          "role": "Editor",
          "deliverable": "Produce evidence-linked report",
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
      "description": "Manage a project from requirements to delivery review.",
      "objectiveLabel": "Project goal",
      "stages": [
        {
          "id": "scope",
          "label": "Scope project",
          "role": "Project Manager",
          "deliverable": "Define requirements, milestones and accountable owners",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "plan",
          "label": "Plan work",
          "role": "Planner",
          "deliverable": "Produce dependency chart, schedule and resources",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": false
        },
        {
          "id": "execute",
          "label": "Coordinate delivery",
          "role": "Coordinator",
          "deliverable": "Track actual progress and unresolved blockers",
          "dependsOn": [
            "plan"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review evidence",
          "role": "QA Reviewer",
          "deliverable": "Verify milestones and deliverables",
          "dependsOn": [
            "execute"
          ],
          "approvalRequired": false
        },
        {
          "id": "accept",
          "label": "Accept handoff",
          "role": "Owner Reviewer",
          "deliverable": "Confirm acceptance and open follow-up work",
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
      "description": "Analyze authorized datasets with reproducible transformations.",
      "objectiveLabel": "Analysis question",
      "stages": [
        {
          "id": "inventory",
          "label": "Inventory data",
          "role": "Data Steward",
          "deliverable": "Document authorized dataset schema, quality and privacy restrictions",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "prepare",
          "label": "Prepare data",
          "role": "Data Engineer",
          "deliverable": "Produce transformations and integrity checks",
          "dependsOn": [
            "inventory"
          ],
          "approvalRequired": false
        },
        {
          "id": "analyze",
          "label": "Analyze dataset",
          "role": "Data Analyst",
          "deliverable": "Provide reproducible calculations and uncertainty",
          "dependsOn": [
            "prepare"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Validate results",
          "role": "Statistical Reviewer",
          "deliverable": "Review methodology, outliers and leakage",
          "dependsOn": [
            "analyze"
          ],
          "approvalRequired": false
        },
        {
          "id": "report",
          "label": "Report insights",
          "role": "Technical Writer",
          "deliverable": "Deliver findings with reproducible scripts and charts",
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
      "id": "knowledge",
      "label": "Knowledge Management",
      "description": "Curate authoritative knowledge and preserve source provenance.",
      "objectiveLabel": "Knowledge collection",
      "stages": [
        {
          "id": "inventory",
          "label": "Inventory sources",
          "role": "Librarian",
          "deliverable": "Identify authorized source documents and access scope",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "classify",
          "label": "Classify knowledge",
          "role": "Knowledge Architect",
          "deliverable": "Define taxonomy, metadata and retrieval structure",
          "dependsOn": [
            "inventory"
          ],
          "approvalRequired": false
        },
        {
          "id": "curate",
          "label": "Curate entries",
          "role": "Knowledge Editor",
          "deliverable": "Produce source-linked summaries and resolve duplicates",
          "dependsOn": [
            "classify"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Verify entries",
          "role": "Reviewer",
          "deliverable": "Check citation accuracy, permissions and freshness",
          "dependsOn": [
            "curate"
          ],
          "approvalRequired": false
        },
        {
          "id": "publish",
          "label": "Approve distribution",
          "role": "Owner Reviewer",
          "deliverable": "Review final audience and sharing boundaries; no external share without approval",
          "dependsOn": [
            "verify"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Sources"
        },
        {
          "key": "completed",
          "label": "Verified entries"
        },
        {
          "key": "approvals",
          "label": "Reviewed collections"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Content sources",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Audience and access scope",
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
          "id": "prototype",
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
            "prototype"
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
      "id": "business-intelligence",
      "label": "Business Intelligence",
      "description": "Build trusted KPI definitions and decision-ready reporting.",
      "objectiveLabel": "Business question",
      "stages": [
        {
          "id": "define",
          "label": "Define KPIs",
          "role": "BI Analyst",
          "deliverable": "Document metrics, owners, units and definitions",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "prepare",
          "label": "Prepare sources",
          "role": "Data Engineer",
          "deliverable": "Validate authorized source joins and time grain",
          "dependsOn": [
            "define"
          ],
          "approvalRequired": false
        },
        {
          "id": "model",
          "label": "Model KPIs",
          "role": "Analytics Engineer",
          "deliverable": "Create reproducible metric calculations and quality checks",
          "dependsOn": [
            "prepare"
          ],
          "approvalRequired": false
        },
        {
          "id": "dashboard",
          "label": "Build dashboard",
          "role": "BI Developer",
          "deliverable": "Prepare chart and filter specification or working dashboard",
          "dependsOn": [
            "model"
          ],
          "approvalRequired": false
        },
        {
          "id": "verify",
          "label": "Verify dashboard",
          "role": "BI Reviewer",
          "deliverable": "Reconcile numbers against source data and document gaps",
          "dependsOn": [
            "dashboard"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Defined KPIs"
        },
        {
          "key": "completed",
          "label": "Reconciled metrics"
        },
        {
          "key": "approvals",
          "label": "Reports"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Metric sources",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Reporting audience",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "marketing",
      "label": "Marketing Campaigns",
      "description": "Plan evidence-based campaigns and reviewed creative assets.",
      "objectiveLabel": "Campaign goal",
      "stages": [
        {
          "id": "strategy",
          "label": "Develop strategy",
          "role": "Marketing Strategist",
          "deliverable": "Document audience, objective and channels",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "creative",
          "label": "Prepare creative",
          "role": "Copywriter",
          "deliverable": "Draft assets, messaging and rights checks",
          "dependsOn": [
            "strategy"
          ],
          "approvalRequired": false
        },
        {
          "id": "measure",
          "label": "Design measurement",
          "role": "Marketing Analyst",
          "deliverable": "Define metrics, baselines and tracking plan",
          "dependsOn": [
            "creative"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review campaign",
          "role": "Brand Reviewer",
          "deliverable": "Check claims, permissions and brand consistency",
          "dependsOn": [
            "measure"
          ],
          "approvalRequired": false
        },
        {
          "id": "launch",
          "label": "Launch approval",
          "role": "Owner Reviewer",
          "deliverable": "Approve exact publications/spend; no sending or paid action automatically",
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
      "description": "Create polished, sourced documents and presentation packages.",
      "objectiveLabel": "Document purpose",
      "stages": [
        {
          "id": "brief",
          "label": "Gather requirements",
          "role": "Document Planner",
          "deliverable": "Identify audience, type and required sections",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "draft",
          "label": "Draft content",
          "role": "Writer",
          "deliverable": "Produce source-linked draft and structured sections",
          "dependsOn": [
            "brief"
          ],
          "approvalRequired": false
        },
        {
          "id": "format",
          "label": "Format deliverable",
          "role": "Designer",
          "deliverable": "Produce requested document file or layout",
          "dependsOn": [
            "draft"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Proofread and verify",
          "role": "Editor",
          "deliverable": "Verify facts, style and accessibility",
          "dependsOn": [
            "format"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve distribution",
          "role": "Owner Reviewer",
          "deliverable": "Review final document and explicit sharing scope",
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
      "id": "social-media",
      "label": "Social Media",
      "description": "Plan and review original social posts and scheduling proposals.",
      "objectiveLabel": "Content campaign",
      "stages": [
        {
          "id": "plan",
          "label": "Plan content",
          "role": "Social Strategist",
          "deliverable": "Create editorial goals and calendar",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "produce",
          "label": "Produce content",
          "role": "Content Creator",
          "deliverable": "Prepare original approved-media drafts",
          "dependsOn": [
            "plan"
          ],
          "approvalRequired": false
        },
        {
          "id": "review",
          "label": "Review content",
          "role": "Brand Reviewer",
          "deliverable": "Verify claims, rights and channel constraints",
          "dependsOn": [
            "produce"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve publication",
          "role": "Owner Reviewer",
          "deliverable": "Confirm exact posts/schedule; no automatic publishing",
          "dependsOn": [
            "review"
          ],
          "approvalRequired": true
        },
        {
          "id": "measure",
          "label": "Measure results",
          "role": "Analyst",
          "deliverable": "Report genuine metrics where authorized, or documented gaps",
          "dependsOn": [
            "approve"
          ],
          "approvalRequired": false
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Planned posts"
        },
        {
          "key": "completed",
          "label": "Reviewed content"
        },
        {
          "key": "approvals",
          "label": "Approved posts"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Channels and audience",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Publication and rights constraints",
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
      "id": "seo",
      "label": "SEO Optimization",
      "description": "Audit authorized websites and prepare evidence-based optimization proposals.",
      "objectiveLabel": "SEO objective",
      "stages": [
        {
          "id": "baseline",
          "label": "Baseline audit",
          "role": "SEO Analyst",
          "deliverable": "Inspect authorized site data; identify gaps and baseline evidence",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "keywords",
          "label": "Research opportunities",
          "role": "SEO Researcher",
          "deliverable": "Provide sourced search intent and relevant phrases",
          "dependsOn": [
            "baseline"
          ],
          "approvalRequired": false
        },
        {
          "id": "recommend",
          "label": "Prepare recommendations",
          "role": "SEO Strategist",
          "deliverable": "Draft technical and content improvements",
          "dependsOn": [
            "keywords"
          ],
          "approvalRequired": false
        },
        {
          "id": "validate",
          "label": "Validate changes",
          "role": "Technical Reviewer",
          "deliverable": "Review accessibility, claims and measurement plan",
          "dependsOn": [
            "recommend"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve implementation",
          "role": "Owner Reviewer",
          "deliverable": "Confirm changes to site scope; no external deployment automatically",
          "dependsOn": [
            "validate"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Audited pages"
        },
        {
          "key": "completed",
          "label": "Verified recommendations"
        },
        {
          "key": "approvals",
          "label": "Approved changes"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Authorized site",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Audience and search goals",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "localization",
      "label": "Translation & Localization",
      "description": "Translate and adapt materials with terminology and QA.",
      "objectiveLabel": "Localization objective",
      "stages": [
        {
          "id": "scope",
          "label": "Define localization brief",
          "role": "Localization Lead",
          "deliverable": "Identify locales, terminology, audience and rights",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "translate",
          "label": "Translate content",
          "role": "Translator",
          "deliverable": "Produce faithful localized draft",
          "dependsOn": [
            "scope"
          ],
          "approvalRequired": false
        },
        {
          "id": "adapt",
          "label": "Review localization",
          "role": "Localization Editor",
          "deliverable": "Adapt language and formatting while preserving meaning",
          "dependsOn": [
            "translate"
          ],
          "approvalRequired": false
        },
        {
          "id": "qa",
          "label": "Language QA",
          "role": "Language Reviewer",
          "deliverable": "Check terminology, numbers, links and context",
          "dependsOn": [
            "adapt"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Approve localized deliverable",
          "role": "Owner Reviewer",
          "deliverable": "Confirm final audience and release scope",
          "dependsOn": [
            "qa"
          ],
          "approvalRequired": true
        }
      ],
      "metrics": [
        {
          "key": "runs",
          "label": "Locales"
        },
        {
          "key": "completed",
          "label": "Reviewed segments"
        },
        {
          "key": "approvals",
          "label": "Approved versions"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Source material",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Target locale and tone",
          "required": true,
          "type": "textarea"
        }
      ]
    },
    {
      "id": "productivity",
      "label": "Personal Productivity",
      "description": "Plan and coordinate personal tasks without unauthorized external effects.",
      "objectiveLabel": "Productivity goal",
      "stages": [
        {
          "id": "capture",
          "label": "Capture work",
          "role": "Task Coordinator",
          "deliverable": "Identify tasks and constraints without unnecessary personal data",
          "dependsOn": [],
          "approvalRequired": false
        },
        {
          "id": "prioritize",
          "label": "Prioritize tasks",
          "role": "Planner",
          "deliverable": "Define priorities, dependencies and time blocks",
          "dependsOn": [
            "capture"
          ],
          "approvalRequired": false
        },
        {
          "id": "prepare",
          "label": "Prepare next actions",
          "role": "Assistant",
          "deliverable": "Draft actionable steps, files or reminders",
          "dependsOn": [
            "prioritize"
          ],
          "approvalRequired": false
        },
        {
          "id": "approve",
          "label": "Review external actions",
          "role": "Owner Reviewer",
          "deliverable": "Approve exact external communications or irreversible actions",
          "dependsOn": [
            "prepare"
          ],
          "approvalRequired": true
        },
        {
          "id": "review",
          "label": "Review progress",
          "role": "Coordinator",
          "deliverable": "Record verified completed tasks and follow-up needs",
          "dependsOn": [
            "approve"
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
          "label": "Prepared actions"
        },
        {
          "key": "approvals",
          "label": "Reviewed outcomes"
        }
      ],
      "inputFields": [
        {
          "id": "brief",
          "label": "Goals and tasks",
          "required": true,
          "type": "textarea"
        },
        {
          "id": "constraints",
          "label": "Time and privacy constraints",
          "required": true,
          "type": "textarea"
        }
      ]
    }
  ]
};
export default pipelineCatalog;
