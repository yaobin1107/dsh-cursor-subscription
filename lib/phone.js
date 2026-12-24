// Native DSH Go panel (no browser globals or Web RPC transport).
export const PHONE_PANEL = "cursor-settings";

const language = (locale) => {
	const english = String(locale ?? "").startsWith("en");
	return (zh, en) => english ? en : zh;
};

export function registerPhonePanel(dshGo, { coordinator, adapter, settings }) {
	if (typeof dshGo?.panel !== "function") return;
	let flow;
	let models = [];
	let draft;
	const actions = Object.create(null);
	const toast = (text) => ({ toast: text, refresh: true });
	const count = (t, value) => t("已选 {value} 个", "{value} selected").replace("{value}", String(value));
	const refresh = async (force, signal) => {
		if (flow?.id) flow = coordinator.read(flow.id);
		const status = await coordinator.accountStatus({ signal });
		models = status.authenticated ? await adapter.listModelsForRpc({ force, signal }) : [];
		return status;
	};
	const pending = (label, run, failure) => ({
		pending: { label, timeoutMs: 30_000 },
		result: async (signal) => {
			try { return await run(signal); }
			catch { return toast(failure); }
		},
	});
	const savedIds = () => {
		const ids = settings.read().selectedModelIds;
		return Array.isArray(ids) ? ids : [];
	};
	// An empty selection means "no filter": every model the API returns stays available.
	const base = () => draft ?? { models: [...savedIds()], revision: settings.read().revision };
	const chosen = (id) => base().models.includes(id);
	const edit = (next) => {
		draft = { models: next, revision: base().revision };
		return { refresh: true };
	};
	const installedActions = new Set();
	const rows = (t) => models.map((model) => {
		const action = `select:${model.id}`;
		if (!installedActions.has(action)) {
			installedActions.add(action);
			actions[action] = (_scope, event) => {
				const tr = language(event?.locale);
				if (!models.some((entry) => entry.id === model.id)) {
					return toast(tr("模型已不在列表中", "Model is no longer in the list"));
				}
				const current = base().models;
				return edit(current.includes(model.id)
					? current.filter((id) => id !== model.id)
					: [...current, model.id]);
			};
		}
		return {
			title: model.name,
			subtitle: model.id,
			action,
			trailing: chosen(model.id) ? "✓" : "",
		};
	});
	actions.selectAll = () => edit([...new Set([...base().models, ...models.map((model) => model.id)])]);
	actions.clearAll = () => edit([]);
	actions.save = (_scope, event) => {
		const t = language(event?.locale);
		const selection = draft;
		if (selection === undefined) return toast(t("没有需要保存的更改", "Nothing to save"));
		return pending(t("正在保存", "Saving"), async () => {
			try { await settings.update({ selectedModelIds: selection.models }, selection.revision); }
			catch {
				if (draft === selection) draft = undefined;
				return toast(t("保存失败，请刷新后重试", "Save failed; refresh and try again"));
			}
			if (draft === selection) draft = undefined;
			return toast(t("已保存", "Saved"));
		}, t("保存失败", "Save failed"));
	};
	actions.refresh = (_scope, event) => {
		const t = language(event?.locale);
		return pending(t("正在刷新", "Refreshing"), async (signal) => {
			await refresh(true, signal);
			return toast(t("已刷新", "Refreshed"));
		}, t("刷新失败", "Refresh failed"));
	};
	actions.login = (_scope, event) => {
		const t = language(event?.locale);
		return pending(t("正在准备授权", "Preparing sign-in"), async () => {
			flow = await coordinator.start();
			return toast(t("请复制链接到浏览器打开", "Copy the link and open it in a browser"));
		}, t("无法开始授权", "Could not start sign-in"));
	};
	actions.copyLogin = (_scope, event) => {
		const t = language(event?.locale);
		if (flow?.id) flow = coordinator.read(flow.id);
		return flow?.phase === "waiting_browser" && flow.authUrl
			? { copy: flow.authUrl, toast: t("已复制登录链接", "Sign-in link copied") }
			: toast(t("登录链接已失效，请刷新", "Sign-in link is no longer available"));
	};
	actions.cancelLogin = (_scope, event) => {
		const t = language(event?.locale);
		return pending(t("正在取消", "Cancelling"), async () => {
			if (flow?.id) flow = await coordinator.cancel(flow.id);
			return toast(t("已取消", "Cancelled"));
		}, t("取消失败", "Could not cancel"));
	};
	// Host-root handoff must be an immediate result of an explicit tap, never a deferred one.
	actions.openSettings = () => ({ type: "hostRoot", op: "settings" });

	// Stable action IDs: an old panel can never select a different model after refresh.
	dshGo.panel(PHONE_PANEL, {
		view: (_scope, caps) => {
			const t = language(caps?.locale);
			const pendingIds = draft?.models;
			const hostRoot = caps?.features?.includes("host-root") === true;
			return {
				v: 2, type: "stack", title: t("Cursor 订阅", "Cursor subscription"),
				children: [
					{ type: "keyValue", items: [
						[t("账户状态", "Account"), { $: "data.status" }],
						[t("已保存", "Saved"), savedIds().length === 0
							? t("全部（未限制）", "All (unrestricted)")
							: count(t, savedIds().length)],
						[t("待保存", "Pending"), pendingIds === undefined
							? "—"
							: pendingIds.length === 0 ? t("全部（未限制）", "All (unrestricted)") : count(t, pendingIds.length)],
					] },
					{ type: "text", text: t("勾选的模型会成为该 provider 的可用模型集合，保存后会话模型选择器只显示这些。全部不勾选表示不限制。", "Checked models become the provider's available set; after saving the chat picker shows only these. Leaving all unchecked means no restriction."), tone: "muted" },
					{ type: "actions", items: [
						{ label: t("刷新账户和模型", "Refresh account and models"), action: "refresh", icon: "refresh" },
						...(flow?.phase === "waiting_browser" ? [
							{ label: t("复制登录链接", "Copy sign-in link"), action: "copyLogin" },
							{ label: t("取消登录", "Cancel sign-in"), action: "cancelLogin" },
						] : [{ label: t("开始浏览器登录", "Start browser sign-in"), action: "login" }]),
						...(hostRoot ? [{ label: t("打开网页端设置", "Open web settings"), action: "openSettings", icon: "settings" }] : []),
					] },
					{ type: "actions", items: [
						{ label: t("全选", "Select all"), action: "selectAll", icon: "check" },
						{ label: t("清空", "Clear"), action: "clearAll", icon: "clear" },
						...(draft !== undefined ? [{ label: t("保存模型", "Save models"), action: "save", icon: "save" }] : []),
					] },
					{ type: "list", items: { $: "data.models" } },
				],
			};
		},
		data: (_scope, emit, caps) => {
			const t = language(caps?.locale);
			let live = true;
			const controller = new AbortController();
			emit({ status: t("正在读取…", "Loading…"), models: rows(t) });
			void refresh(false, controller.signal).then((status) => {
				if (!live) return;
				emit({ status: status.authenticated ? t("已登录", "Signed in") : t("未登录", "Not signed in"), models: rows(t) });
			}, () => { if (live) emit({ status: t("读取失败，请刷新", "Could not read account; refresh to retry"), models: rows(t) }); });
			return () => { live = false; controller.abort(); };
		},
		actions,
	});
}
