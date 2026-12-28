import { useEffect, useState } from "react";
import axios from "axios";
import { LEADS_API } from "./leadHelpers";

const NONE = { due: 0, overdue: 0 };

/** Leads this user has to follow up today (badge on the Leads menu item), refreshed every 2 minutes and after changes */
export default function useLeadsCount(enabled) {
  const [count, setCount] = useState(NONE);
  useEffect(() => {
    if (!enabled) return setCount(NONE);
    let live = true;
    const load = () =>
      axios
        .get(`${LEADS_API}/my-count`)
        .then((r) => live && setCount(r.data))
        .catch(() => {});
    load();
    const timer = setInterval(load, 2 * 60 * 1000);
    window.addEventListener("leads-changed", load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("leads-changed", load);
    };
  }, [enabled]);
  return count;
}
