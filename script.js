const workflowConfig = [
  { title: "接收整条线路巡检指令", detail: "已接收调度中心整线巡检任务。" },
  { title: "自动调度机巢并校验设备状态", detail: "机巢、无人机、电池与载荷健康检查中。" },
  { title: "拆分单兵巡检任务并分配无人机", detail: "按线路分段与优先级自动生成单兵任务。" },
  { title: "基于覆盖范围计算最优航线", detail: "结合线路走向、地形与禁飞区进行路径优化。" },
  { title: "剔除冗余航迹并下发飞行计划", detail: "通过轨迹重叠分析减少重复巡检。" },
  { title: "多源感知实时回传巡检数据", detail: "视频、红外、点云与定位数据并发回传。" },
  { title: "AI 识别隐患缺陷并风险分级", detail: "自动识别缺陷并输出风险等级。" },
  { title: "自动生成并推送完整巡检报告", detail: "闭环生成报告并推送运维系统。" },
];

const streamTemplates = [
  { name: "可见光视频", value: "0 帧", trend: "等待数据" },
  { name: "红外温度", value: "-- ℃", trend: "等待数据" },
  { name: "激光点云", value: "0 点", trend: "等待数据" },
  { name: "RTK 定位", value: "--", trend: "等待数据" },
];

const workflowCards = document.getElementById("workflowCards");
const streamCards = document.getElementById("streamCards");
const taskTable = document.getElementById("taskTable");
const reportEl = document.getElementById("report");
const currentStepEl = document.getElementById("currentStep");
const overallProgressEl = document.getElementById("overallProgress");
const overallBarEl = document.getElementById("overallBar");
const llmPromptEl = document.getElementById("llmPrompt");
const llmSummaryEl = document.getElementById("llmSummary");
const taskTagsEl = document.getElementById("taskTags");

const activeDronesEl = document.getElementById("activeDrones");
const etaEl = document.getElementById("eta");
const trimRateEl = document.getElementById("trimRate");
const defectsEl = document.getElementById("defects");

const startBtn = document.getElementById("startBtn");
const parseBtn = document.getElementById("parseBtn");

let isRunning = false;
let parsedMission = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function matchNumber(prompt, patterns, fallback) {
  for (const pattern of patterns) {
    const match = prompt.match(pattern);
    if (match) {
      return Number(match[1]);
    }
  }
  return fallback;
}

function extractLineName(prompt) {
  const preferred = prompt.match(/(?:对|针对)\s*([\w\u4e00-\u9fa5-]{2,40}?线)/i);
  if (preferred) {
    return preferred[1];
  }
  const fallback = prompt.match(/([\w\u4e00-\u9fa5-]{2,40}?线)/i);
  return fallback ? fallback[1] : "220kV东江主干线";
}

function extractFocus(prompt) {
  const focusMap = ["绝缘子", "树障", "导线异物", "金具", "通道", "杆塔", "温升", "覆冰"];
  const hits = focusMap.filter((k) => prompt.includes(k));
  return hits.length ? hits : ["绝缘子", "树障"];
}

function parseMissionFromPrompt(prompt) {
  const lineName = extractLineName(prompt);
  const distance = Math.max(
    10,
    matchNumber(
      prompt,
      [
        /(?:全长|长度|里程)\s*[:：]?\s*(\d{1,4})\s*(?:公里|km|KM)/,
        /(\d{1,4})\s*(?:公里|km|KM)/,
      ],
      128
    )
  );
  const dockCount = Math.max(
    1,
    matchNumber(
      prompt,
      [/(?:机巢|站点)\s*[:：]?\s*(\d{1,3})\s*个?/, /调用\s*(\d{1,3})\s*个?\s*(?:机巢|站点)/],
      3
    )
  );
  const droneCount = Math.max(
    1,
    matchNumber(
      prompt,
      [
        /(?:单兵无人机|无人机|航机)\s*[:：]?\s*(\d{1,3})\s*架?/,
        /(\d{1,3})\s*架?\s*(?:单兵无人机|无人机|航机)/,
        /调用\s*(\d{1,3})\s*架?\s*(?:单兵无人机|无人机|航机)/,
      ],
      9
    )
  );
  const focus = extractFocus(prompt);

  return {
    lineName,
    distance,
    dockCount,
    droneCount,
    focus,
    raw: prompt,
  };
}

function renderParsedMission(mission) {
  llmSummaryEl.textContent = `请对${mission.lineName}执行整线，全长 ${mission.distance}km，机巢 ${mission.dockCount}个，单兵无人机 ${mission.droneCount} 架。`;
  const tags = [
    `线路：${mission.lineName}`,
    `里程：${mission.distance}km`,
    `机巢：${mission.dockCount}`,
    `无人机：${mission.droneCount}`,
    `重点排查：${mission.focus.join("、")}`,
  ];
  taskTagsEl.innerHTML = tags.map((tag) => `<span class="tag">${tag}</span>`).join("");
}

function initWorkflowCards() {
  workflowCards.innerHTML = workflowConfig
    .map(
      (step, idx) => `<article class="wf-card" data-step="${idx}">
        <div class="wf-top">
          <h3>${idx + 1}. ${step.title}</h3>
          <span class="badge pending">待执行</span>
        </div>
        <p class="wf-detail">${step.detail}</p>
        <p class="wf-meta">状态更新时间：--</p>
      </article>`
    )
    .join("");
}

function initStreamCards() {
  streamCards.innerHTML = streamTemplates
    .map(
      (item, idx) => `<article class="stream-card" data-stream="${idx}">
        <h3>${item.name}</h3>
        <p class="stream-value">${item.value}</p>
        <p class="stream-trend">${item.trend}</p>
      </article>`
    )
    .join("");
}

function updateStepStatus(index, status, detail) {
  const card = workflowCards.querySelector(`[data-step="${index}"]`);
  if (!card) return;
  const badge = card.querySelector(".badge");
  const detailEl = card.querySelector(".wf-detail");
  const metaEl = card.querySelector(".wf-meta");

  card.classList.remove("active", "done", "error");
  badge.className = `badge ${status}`;

  if (status === "running") {
    card.classList.add("active");
    badge.textContent = "执行中";
  } else if (status === "done") {
    card.classList.add("done");
    badge.textContent = "已完成";
  } else if (status === "error") {
    card.classList.add("error");
    badge.textContent = "异常";
  } else {
    badge.textContent = "待执行";
  }

  if (detail) {
    detailEl.textContent = detail;
  }
  metaEl.textContent = `状态更新时间：${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`;
}

function updateOverallProgress(doneCount) {
  const percent = Math.round((doneCount / workflowConfig.length) * 100);
  overallProgressEl.textContent = `${percent}%`;
  overallBarEl.style.width = `${percent}%`;
}

function planTasks(docks, drones, distance, focus) {
  const total = Math.max(1, drones);
  const kmPerDrone = (distance / total).toFixed(1);
  return Array.from({ length: total }, (_, i) => {
    const drone = `UAV-${String(i + 1).padStart(2, "0")}`;
    const dock = `机巢-${(i % docks) + 1}`;
    const focusItem = focus[i % focus.length];
    return {
      drone,
      dock,
      mission: `巡检 ${kmPerDrone}km（重点:${focusItem}）`,
      route: "待起飞",
      ai: "待识别",
    };
  });
}

function renderTasks(tasks) {
  taskTable.innerHTML = tasks
    .map(
      (t) => `<tr>
      <td>${t.drone}</td>
      <td>${t.dock}</td>
      <td>${t.mission}</td>
      <td>${t.route}</td>
      <td>${t.ai}</td>
    </tr>`
    )
    .join("");
}

function updateStreams(stepIndex, defects) {
  const updates = [
    ["420 帧", "稳定回传 24fps"],
    [`${35 + stepIndex} ℃`, "温度差分模型运行中"],
    [`${(stepIndex + 1) * 6200} 点`, "点云拼接完成"],
    ["RTK FIX", "厘米级定位稳定"],
  ];

  streamCards.querySelectorAll(".stream-card").forEach((card, idx) => {
    const valueEl = card.querySelector(".stream-value");
    const trendEl = card.querySelector(".stream-trend");
    const [value, trend] = updates[idx];
    valueEl.textContent = value;
    trendEl.textContent = stepIndex >= 5 ? trend : "等待数据";
    if (stepIndex >= 5) {
      card.classList.add("live");
    }
    if (idx === 1 && stepIndex >= 6) {
      trendEl.textContent = `发现 ${Math.max(1, Math.floor(defects * 0.3))} 处温升异常`;
    }
  });
}

function updateReport({ lineName, distance, defects, eta, trimRate, tasks, focus }) {
  reportEl.textContent = `【电力线路智能巡检报告】\n
线路：${lineName}\n总里程：${distance} km\n执行无人机：${tasks.length} 架\n预计完成时间：${eta}\n冗余航迹剔除率：${trimRate}\n重点排查项：${focus.join("、")}\n识别缺陷总数：${defects}\n
缺陷分级建议：\n- 一般缺陷：${Math.max(1, Math.floor(defects * 0.5))} 项\n- 关注缺陷：${Math.max(1, Math.floor(defects * 0.3))} 项\n- 紧急缺陷：${Math.max(0, defects - Math.floor(defects * 0.8))} 项\n
调度策略：\n1. 机巢协同并行放飞，覆盖全线路。\n2. AI 动态修正航线，避开重复航迹。\n3. 高风险缺陷触发工单并推送运维班组。\n
系统状态：巡检流程已闭环，报告自动推送完成。`;
}

function parseCurrentPrompt() {
  const prompt = llmPromptEl.value.trim();
  parsedMission = parseMissionFromPrompt(prompt || "请对220kV东江主干线执行整线巡检，长度128公里，调用3个机巢和9架无人机，重点排查绝缘子与树障。");
  renderParsedMission(parsedMission);
  return parsedMission;
}

async function runDemo(mission) {
  if (isRunning) return;
  isRunning = true;
  startBtn.disabled = true;
  parseBtn.disabled = true;
  startBtn.textContent = "巡检执行中...";

  initWorkflowCards();
  initStreamCards();

  const { lineName, distance, dockCount, droneCount, focus } = mission;
  const tasks = planTasks(dockCount, droneCount, distance, focus);
  renderTasks(tasks);

  const eta = `${Math.max(35, Math.round(distance / 2.4))} 分钟`;
  const trimRate = `${Math.min(34, Math.max(12, Math.round(droneCount * 2.6)))}%`;
  const defects = Math.max(2, Math.round(distance / 18 + droneCount / 3));

  activeDronesEl.textContent = tasks.length;
  etaEl.textContent = eta;
  trimRateEl.textContent = "0%";
  defectsEl.textContent = "0";

  for (let i = 0; i < workflowConfig.length; i += 1) {
    const stepTitle = workflowConfig[i].title;
    currentStepEl.textContent = stepTitle;
    updateStepStatus(i, "running");

    if (i === 1) {
      updateStepStatus(i, "running", `已完成 ${dockCount} 个机巢健康检查，全部可用。`);
    }
    if (i === 2) {
      updateStepStatus(i, "running", `已拆分 ${tasks.length} 个单兵任务并下发。`);
    }
    if (i >= 3) {
      tasks.forEach((task, idx) => {
        if (i === 3) task.route = idx % 2 ? "规划完成" : "规划中";
        if (i === 4) task.route = "已下发";
        if (i === 5) task.route = "执行中";
        if (i >= 6) task.ai = idx % 3 ? "未见异常" : "识别到绝缘子缺陷";
      });
      renderTasks(tasks);
    }

    if (i >= 4) {
      trimRateEl.textContent = `${Math.round(((i - 3) / 2) * Number(trimRate.replace("%", "")))}%`;
    }
    if (i >= 5) {
      updateStreams(i, defects);
    }
    if (i >= 6) {
      defectsEl.textContent = defects;
    }

    await sleep(650);
    updateStepStatus(i, "done", `阶段完成：${stepTitle}`);
    updateOverallProgress(i + 1);
  }

  trimRateEl.textContent = trimRate;
  updateReport({ lineName, distance, defects, eta, trimRate, tasks, focus });
  currentStepEl.textContent = "全部流程完成";

  startBtn.disabled = false;
  parseBtn.disabled = false;
  startBtn.textContent = "重新执行巡检";
  isRunning = false;
}

initWorkflowCards();
initStreamCards();
parseCurrentPrompt();

parseBtn.addEventListener("click", parseCurrentPrompt);
startBtn.addEventListener("click", async () => {
  const mission = parseCurrentPrompt();
  await runDemo(mission);
});
