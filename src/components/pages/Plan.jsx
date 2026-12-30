import React, { useState } from "react";
import Tasks from "./Tasks.jsx";
import Upcoming from "./Upcoming.jsx";
import { PageHeader, SegmentedTabs } from "../ui/ProductUI.jsx";

const VIEWS = [
  { key:"task",label:"Tasks" },{ key:"habit",label:"Habits" },{ key:"interest",label:"Interests" },
  { key: "schedule", label: "Schedule", detail: "Classes and deadlines" },
];

export default function Plan({ go, route }) {
  const [view, setView] = useState(
    { "plan-schedule": "schedule", "plan-habits": "habit" }[route] || "task",
  );

  React.useEffect(()=>{
    const show=()=>setView('task');
    window.addEventListener('adret:find-task',show);
    return()=>window.removeEventListener('adret:find-task',show);
  },[]);
  return (
    <div className="product-page plan-workspace planner-studio">
      <PageHeader eyebrow="Planner">
        <SegmentedTabs items={VIEWS} value={view} onChange={setView} label="Planning views"/>
      </PageHeader>
      <div className="product-page-body plan-workspace-body">
        {view !== "schedule" ? (
          <Tasks key={view} selectedKind={view} embedded go={go}/>
        ) : (
          <Upcoming go={go} embedded />
        )}
      </div>
    </div>
  );
}
