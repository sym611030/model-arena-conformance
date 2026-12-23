# Reference Projects

The table uses GitHub snapshots checked on 2026-12-23. Stars change over time and are contextual signals.

| Project | Type | License | Reference value |
| --- | --- | --- | --- |
| [lm-sys/FastChat](https://github.com/lm-sys/FastChat) | Online arena and serving | Apache-2.0 | Anonymous battles, controller/worker serving, votes, Elo, arena monitoring |
| [betagouv/ComparIA](https://github.com/betagouv/ComparIA) | Public organization arena | Apache-2.0 | Sector and language instances, Bradley-Terry, 95% intervals, open datasets |
| [llm-ring/lmring](https://github.com/llm-ring/lmring) | Self-hosted comparison product | Apache-2.0 | Multi-provider UI, auth, charts, text/image/video comparisons, Docker deployment |
| [orq-ai/orq-arena](https://github.com/orq-ai/orq-arena) | Own-data arena benchmark | MIT | Cost preflight, round-robin battles, swapped judging, CI, rejudge, HTML reports |
| [OpenEuroLLM/JudgeArena](https://github.com/OpenEuroLLM/JudgeArena) | Judge evaluation toolkit | Apache-2.0 | Swappable judges, task registry, cache, replay, multilingual evaluation |
| [elementshq/jury-arena](https://github.com/elementshq/jury-arena) | Production prompt evaluation | Apache-2.0 | Multi-judge consensus, Elo/Glicko-2, trace review, PDF attachments |
| [Arena-OSS/arena-hard-auto](https://github.com/Arena-OSS/arena-hard-auto) | Automated pairwise benchmark | Apache-2.0 | Hard prompts, judge ensemble, style control, benchmark quality metrics |
| [modelscope/evalscope](https://github.com/modelscope/evalscope) | General evaluation platform | Apache-2.0 | LLM/VLM/Agent evaluation, load testing, diagnostics, raw response tracing |
| [open-compass/opencompass](https://github.com/open-compass/opencompass) | Large benchmark platform | Apache-2.0 | Dataset/model/runner/evaluator adapters, distributed execution, result aggregation |
| [RouteWorks/RouterArena](https://github.com/RouteWorks/RouterArena) | Router arena | Apache-2.0 | Accuracy, cost, optimality, robustness, latency, submission gates |
| [OpenGVLab/Multi-Modality-Arena](https://github.com/OpenGVLab/Multi-Modality-Arena) | Vision-language arena | Source terms | Multimodal battle flow and visual answer comparison |
| [EleutherAI/lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness) | Evaluation harness | Apache-2.0 | Standard task schemas, backend plugins, logging, aggregations |
| [huggingface/lighteval](https://github.com/huggingface/lighteval) | Evaluation toolkit | MIT | Large task registry, backend adapters, reproducible tracking |
| [DaoyuanLi2816/pairjudge](https://github.com/DaoyuanLi2816/pairjudge) | Pairwise judge component | MIT | Position-bias correction, budget-aware judging, pseudo-labeling |

## Product decisions derived from references

- Use FastChat's battle and worker separation as an architectural reference.
- Use orq-arena and JudgeArena for evidence, replay, and judge reliability.
- Use ComparIA for tenant and sector deployment concepts.
- Use OpenCompass and EvalScope for adapter boundaries and diagnostics.
- Use RouterArena for service-quality and cost dimensions.
- Use Arena-Hard-Auto for hard prompts and judge quality checks.

## Visual references

- [FastChat arena screenshots and demo](https://github.com/lm-sys/FastChat)
- [compar:IA arena and ranking](https://comparia.beta.gouv.fr/)
- [LMRing screenshots](https://github.com/llm-ring/lmring/tree/main/docs/assets)
- [orq-arena report examples](https://github.com/orq-ai/orq-arena/tree/master/docs/assets)
- [EvalScope visualization examples](https://evalscope.readthedocs.io/en/latest/get_started/visualization.html)
- [ChainForge experiment canvas](https://github.com/ianarawjo/ChainForge)

These references are inspiration sources. Their code, screenshots, datasets, and terms must be reviewed independently before reuse.
