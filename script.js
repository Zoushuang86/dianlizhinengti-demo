const steps = [
  "接收整条线路巡检指令",
  "自动调度机巢并校验设备状态",
  "拆分单兵巡检任务并分配无人机",
  "基于覆盖范围计算最优航线",
  "剔除冗余航迹并下发飞行计划",
  "多源感知实时回传巡检数据",
  "AI 识别隐患缺陷并风险分级",
  "自动生成并推送完整巡检报告",
];

const workflowEl = document.getElementById("workflow");
const taskTable = document.getElementById("taskTable");
const reportEl = document.getElementById("report");

const activeDronesEl = document.getElementById("activeDrones");
const etaEl = document.getElementById("eta");
const trimRateEl = document.getElementById("trimRate");
const defectsEl = document.getElementById("defects");

const startBtn = document.getElementById("startBtn");

steps.forEach((step) => {
  const li = document.createElement("li");
  li.textContent = step;
  workflowEl.appendChild(li);
});

function planTasks(docks, drones, distance) {
  const total = Math.max(1, drones);
  const kmPerDrone = (distance / total).toFixed(1);
  const tasks = Array.from({ length: total }, (_, i) => {
    const drone = `UAV-${String(i + 1).padStart(2, "0")}`;
    const dock = `机巢-${(i % docks) + 1}`;
    return {
      drone,
      dock,
      mission: `巡检 ${kmPerDrone}km 区段`,
      route: "待起飞",
      ai: "待识别",
    };
  });
  return tasks;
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

function updateReport({ lineName, distance, defects, eta, trimRate, tasks }) {
  const levels = ["一般", "关注", "紧急"];
  reportEl.textContent = `【电力线路智能巡检报告】\n
线路：${lineName}\n总里程：${distance} km\n执行无人机：${tasks.length} 架\n预计完成时间：${eta}\n冗余航迹剔除率：${trimRate}\n识别缺陷总数：${defects}\n
缺陷分级建议：\n- 一般缺陷：${Math.max(1, Math.floor(defects * 0.5))} 项\n- 关注缺陷：${Math.max(1, Math.floor(defects * 0.3))} 项\n- 紧急缺陷：${Math.max(0, defects - Math.floor(defects * 0.8))} 项\n
调度策略：\n1. 机巢协同并行放飞，覆盖全线路。\n2. AI 动态修正航线，避开重复航迹。\n3. 高风险缺陷触发工单并推送运维班组。\n
系统状态：巡检流程已闭环，报告自动推送完成。`;
}

async function runDemo() {
  const lineName = document.getElementById("lineName").value;
  const distance = Number(document.getElementById("distance").value);
  const docks = Number(document.getElementById("dockCount").value);
  const drones = Number(document.getElementById("droneCount").value);

  const tasks = planTasks(docks, drones, distance);
  renderTasks(tasks);

  const eta = `${Math.max(35, Math.round(distance / 2.4))} 分钟`;
  const trimRate = `${Math.min(34, Math.max(12, Math.round(drones * 2.6)))}%`;
  const defects = Math.max(2, Math.round(distance / 18 + drones / 3));

  activeDronesEl.textContent = tasks.length;
  etaEl.textContent = eta;
  trimRateEl.textContent = trimRate;
  defectsEl.textContent = "0";

  const items = Array.from(workflowEl.querySelectorAll("li"));
  for (let i = 0; i < items.length; i += 1) {
    items[i].classList.add("active");
    if (i >= 3) {
      tasks.forEach((task, idx) => {
        if (i === 3) task.route = idx % 2 ? "规划完成" : "规划中";
        if (i === 4) task.route = "已下发";
        if (i === 5) task.route = "执行中";
        if (i >= 6) task.ai = idx % 3 ? "未见异常" : "识别到绝缘子缺陷";
      });
      renderTasks(tasks);
    }
    if (i >= 6) {
      defectsEl.textContent = defects;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    items[i].classList.remove("active");
    items[i].classList.add("done");
  }

  updateReport({ lineName, distance, defects, eta, trimRate, tasks });
}

startBtn.addEventListener("click", () => {
  runDemo();
});
