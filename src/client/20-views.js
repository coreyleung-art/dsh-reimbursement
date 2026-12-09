    // ---------------------------------------------------------------------
    // 小表格组件（每行先构建成变量，避免深层嵌套出错）
    // ---------------------------------------------------------------------
    function RbTable(props) {
      return h('div', { className: 'rb-scroll', style: props.style },
        h('table', { className: 'rb-table' },
          h('thead', null, h('tr', null, props.head.map((cell, index) => h('th', {
            key: 'h' + String(index),
            className: cell.num ? 'rb-num' : null,
          }, cell.label)))),
          h('tbody', null, props.rows)));
    }

    // ---------------------------------------------------------------------
    // 新建批次
    // ---------------------------------------------------------------------
    function RbCreateForm(props) {
      const districts = props.districts || [];
      const [month, setMonth] = useState(rbCurrentMonth());
      const [targets, setTargets] = useState(() => {
        const initial = {};
        for (const district of districts) initial[district.id] = String(district.monthlyTarget || 0);
        return initial;
      });
      const [busy, setBusy] = useState(false);
      const total = districts.reduce((sum, district) => sum + (Number(targets[district.id]) || 0), 0);
      const totalMod = total % 50;

      const submit = async () => {
        setBusy(true);
        try {
          const payload = {
            month: month,
            districts: districts.map((district) => ({ districtId: district.id, target: Number(targets[district.id]) || 0 })),
          };
          const result = await props.store.call('/batches', { method: 'POST', body: payload }, '批次已创建');
          if (result !== null && result.batch) props.onCreated(result.batch.id);
        } finally {
          setBusy(false);
        }
      };

      const fields = districts.map((district) => h(RbField, {
        key: district.id,
        label: district.name,
        hint: '目标金额（元）',
      }, h(RbInput, {
        type: 'number',
        value: targets[district.id] === undefined ? '' : targets[district.id],
        onChange: (value) => setTargets(Object.assign({}, targets, { [district.id]: value })),
        step: 50,
        min: 0,
      })));

      const actions = h('div', { className: 'rb-form-actions' },
        h('span', { className: totalMod !== 0 ? 'rb-chip-warn' : 'rb-muted' },
          '合计 ' + rbMoney(total) + (totalMod !== 0 ? ' · 不是 50 的倍数，会有零头' : ' · 可精确平账')),
        h(RbButton, { variant: 'link', onClick: props.onCancel }, '取消'),
        h(RbButton, { variant: 'primary', disabled: busy || total <= 0, onClick: submit },
          busy ? '创建中…' : '创建并排产'));

      return h('div', { className: 'rb-form' },
        h(RbField, { label: '月份', hint: 'YYYY-MM' }, h(RbInput, { value: month, onChange: setMonth, placeholder: '2026-11' })),
        fields,
        actions);
    }

    // ---------------------------------------------------------------------
    // 批次列表
    // ---------------------------------------------------------------------
    function RbSimulationCard(props) {
      const sim = props.sim;
      const s = sim.summary;
      const stats = [
        { label: '场景数', value: String(sim.scenarios) + ' 个' },
        { label: '精确平账率', value: String(s.exactRate) + '%', tone: s.exactRate >= 90 ? 'good' : 'warn' },
        { label: '平均场次', value: String(s.avgSessions) },
        { label: 'P95 场次', value: String(s.p95Sessions) },
        { label: '平均单主题占比', value: String(s.avgTopShare) + '%' },
        { label: '最大偏差', value: rbSignedMoney(s.maxAbsDiff) },
      ];
      return h('div', { style: { marginBottom: '12px' } },
        h('div', { className: 'rb-section-title' },
          h('span', null, '仿真结果（种子 ' + String(sim.seed) + '）'),
          h(RbButton, { variant: 'link', onClick: props.onClose }, '关闭')),
        h('div', { className: 'rb-stat-row' }, stats.map((item) => h(RbStat, { key: item.label, label: item.label, value: item.value, tone: item.tone }))),
        h('div', { className: 'rb-warn' },
          h('strong', null, '纯数字模拟：'),
          '不生成图片、不产生凭证；只用来验证倒推算法在几百个合成月份上的表现。'),
        sim.worst
          ? h('div', { className: 'rb-muted', style: { marginBottom: '10px' } },
            '最差场景：目标 ' + rbMoney(sim.worst.target) + ' / 已排 ' + rbMoney(sim.worst.planned) +
            ' / 偏差 ' + rbSignedMoney(sim.worst.diff) + ' / 单主题最高 ' + String(sim.worst.topShare) + '%')
          : null,
        h(RbTable, {
          head: [
            { label: '月' }, { label: '场景' }, { label: '目标', num: true }, { label: '已排', num: true },
            { label: '偏差', num: true }, { label: '场次', num: true }, { label: '主题数', num: true }, { label: '最高占比', num: true },
          ],
          rows: sim.sample.map((row) => h('tr', { key: String(row.monthIndex) + '-' + String(row.scenario) },
            h('td', null, 'M' + String(row.monthIndex + 1)),
            h('td', null, '#' + String(row.scenario + 1)),
            h('td', { className: 'rb-num' }, rbMoney(row.target)),
            h('td', { className: 'rb-num' }, rbMoney(row.planned)),
            h('td', { className: 'rb-num' }, rbSignedMoney(row.diff)),
            h('td', { className: 'rb-num' }, String(row.sessions)),
            h('td', { className: 'rb-num' }, String(row.themes)),
            h('td', { className: 'rb-num' }, String(row.topShare) + '%'))),
          style: { maxHeight: '24vh' },
        }));
    }

    function RbBatchesView(props) {
      const store = props.store;
      const batches = store.state.batches || [];
      const [creating, setCreating] = useState(false);
      const [sim, setSim] = useState(null);
      const [simBusy, setSimBusy] = useState(false);

      const runSimulation = async () => {
        setSimBusy(true);
        try {
          const result = await rbRequest('/simulate', { method: 'POST', body: {} });
          setSim(result);
        } catch (error) {
          store.toast(error && error.message ? error.message : String(error), 'error');
        } finally {
          setSimBusy(false);
        }
      };

      const cards = batches.map((batch) => {
        const meta = h('div', { className: 'rb-card-meta' },
          h('span', null, '目标 ' + rbMoney(batch.totalTarget)),
          h('span', null, '已排 ' + rbMoney(batch.totalPlanned)),
          h('span', null, String(batch.sessionCount || 0) + ' 场'),
          h('span', null, batch.solvedAt ? '算于 ' + rbTime(batch.solvedAt) : '未计算'));
        return h('div', { key: batch.id, className: 'rb-card', onClick: () => props.onOpen(batch.id) },
          h('div', { className: 'rb-card-head' },
            h('div', { className: 'rb-card-title' }, batch.code + ' · ' + batch.month),
            h(RbChip, { tone: batch.status === 'planned' ? 'good' : 'warn' }, batch.status === 'planned' ? '已排产' : '待排产')),
          meta);
      });

      const empty = h(RbEmpty, { title: '还没有批次', text: '点右上角「新建批次」，填当月各片区目标金额，系统会倒推场次组合。' });

      return h('div', null,
        h('div', { className: 'rb-section-title' },
          h('span', null, '批次'),
          h('span', { className: 'rb-toolbar' },
            h(RbButton, { onClick: runSimulation, disabled: simBusy }, simBusy ? '模拟中…' : '仿真压测'),
            h(RbButton, { variant: creating ? 'link' : 'primary', onClick: () => setCreating(!creating) },
              creating ? '收起' : '新建批次'))),
        sim === null ? null : h(RbSimulationCard, { sim: sim, onClose: () => setSim(null) }),
        creating ? h(RbCreateForm, {
          districts: store.state.districts,
          store: store,
          onCancel: () => setCreating(false),
          onCreated: (id) => { setCreating(false); props.onOpen(id); },
        }) : null,
        batches.length === 0 && !creating ? empty : cards);
    }

    // ---------------------------------------------------------------------
    // 批次详情
    // ---------------------------------------------------------------------
    function RbDistrictSummary(props) {
      const rows = props.plan.byDistrict.map((item) => h('tr', { key: item.districtId },
        h('td', null, item.name),
        h('td', { className: 'rb-num' }, rbMoney(item.target)),
        h('td', { className: 'rb-num' }, rbMoney(item.planned)),
        h('td', { className: 'rb-num' }, rbSignedMoney(item.diff)),
        h('td', { className: 'rb-num' }, String(item.sessions))));
      return h(RbTable, {
        head: [
          { label: '片区' }, { label: '目标', num: true }, { label: '已排', num: true },
          { label: '差额', num: true }, { label: '场次', num: true },
        ],
        rows: rows,
        style: { maxHeight: '26vh' },
      });
    }

    function RbThemeSummary(props) {
      const rows = props.plan.byTheme.map((item) => h('tr', { key: item.themeId },
        h('td', null, item.themeName),
        h('td', { className: 'rb-num' }, rbMoney(item.price)),
        h('td', { className: 'rb-num' }, String(item.count)),
        h('td', { className: 'rb-num' }, rbMoney(item.amount)),
        h('td', { className: 'rb-num' }, rbPercent(item.count, props.plan.sessionCount))));
      return h(RbTable, {
        head: [
          { label: '主题' }, { label: '单价', num: true }, { label: '场次', num: true },
          { label: '金额', num: true }, { label: '占比', num: true },
        ],
        rows: rows,
        style: { maxHeight: '26vh' },
      });
    }

    function RbSessionTable(props) {
      const rows = props.plan.sessions.map((session) => h('tr', { key: session.no },
        h('td', { className: 'rb-mono' }, String(session.no).padStart(3, '0')),
        h('td', null, session.districtName),
        h('td', null, session.branchName),
        h('td', null, session.themeName),
        h('td', { className: 'rb-num' }, rbMoney(session.price)),
        h('td', { className: 'rb-num' }, String(session.people)),
        h('td', { className: 'rb-num' }, rbMoney(session.amount))));
      return h(RbTable, {
        head: [
          { label: '序号' }, { label: '片区' }, { label: '支行' }, { label: '主题' },
          { label: '单价', num: true }, { label: '人数', num: true }, { label: '金额', num: true },
        ],
        rows: rows,
      });
    }

    function RbCheckResult(props) {
      const check = props.check;
      const summary = check.summary;
      const tone = check.verdict === 'pass' ? 'good' : check.verdict === 'warn' ? 'warn' : 'bad';
      const stats = [
        { label: '判定', value: check.verdict === 'pass' ? '可提交' : check.verdict === 'warn' ? '有提示' : '被阻断', tone: tone },
        { label: '平均得分', value: String(check.score), tone: check.score >= 80 ? 'good' : 'warn' },
        { label: '场次', value: String(summary.sessions) },
        { label: '通过', value: String(summary.passed), tone: 'good' },
        { label: '阻断', value: String(summary.failed), tone: summary.failed > 0 ? 'bad' : null },
        { label: '提示', value: String(summary.warnings), tone: summary.warnings > 0 ? 'warn' : null },
      ];
      const rows = check.sessions.map((item) => {
        const issues = item.findings.map((finding) => '[' + finding.ruleId + '] ' + finding.message).join('；');
        const chipTone = item.verdict === 'pass' ? 'good' : item.verdict === 'warn' ? 'warn' : 'bad';
        return h('tr', { key: item.sessionKey },
          h('td', { className: 'rb-mono' }, String(item.no).padStart(3, '0')),
          h('td', null, item.branchName),
          h('td', null, item.themeName),
          h('td', null, h(RbChip, { tone: chipTone }, item.verdict === 'pass' ? '通过' : item.verdict === 'warn' ? '提示' : '阻断')),
          h('td', { className: 'rb-num' }, String(item.score)),
          h('td', { className: 'rb-muted' }, issues === '' ? '—' : issues));
      });
      return h('div', { style: { marginBottom: '14px' } },
        h('div', { className: 'rb-section-title' },
          h('span', null, '证据链审查（标准来源：' + (check.standardSource === 'derived' ? '历史推导' : '默认') + '）'),
          h(RbButton, { variant: 'link', onClick: props.onClose }, '关闭')),
        h('div', { className: 'rb-stat-row' }, stats.map((item) => h(RbStat, { key: item.label, label: item.label, value: item.value, tone: item.tone }))),
        h(RbTable, {
          head: [
            { label: '序号' }, { label: '支行' }, { label: '主题' }, { label: '判定' },
            { label: '得分', num: true }, { label: '问题' },
          ],
          rows: rows,
          style: { maxHeight: '30vh' },
        }));
    }

    function RbBatchDetail(props) {
      const store = props.store;
      const [batch, setBatch] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [check, setCheck] = useState(null);
      const [checking, setChecking] = useState(false);

      const load = useCallback(async () => {
        setLoading(true);
        try {
          const payload = await rbRequest('/batches/' + encodeURIComponent(props.batchId));
          setBatch(payload.batch);
        } catch (error) {
          store.toast(error && error.message ? error.message : String(error), 'error');
        } finally {
          setLoading(false);
        }
      }, [props.batchId, store]);

      useEffect(() => { load(); }, [load]);

      const solve = async () => {
        setBusy(true);
        try {
          const result = await rbRequest('/batches/' + encodeURIComponent(props.batchId) + '/solve', { method: 'POST', body: {} });
          setBatch(result.batch);
          store.toast('已重新排产', 'success');
        } catch (error) {
          store.toast(error && error.message ? error.message : String(error), 'error');
        } finally {
          setBusy(false);
        }
      };

      const remove = async () => {
        const code = batch === null ? '' : batch.code;
        if (!window.confirm('删除批次 ' + code + '？删除后不可恢复。')) return;
        const result = await store.call('/batches/' + encodeURIComponent(props.batchId), { method: 'DELETE' }, '批次已删除');
        if (result !== null) props.onBack();
      };

      const runCheck = async () => {
        setChecking(true);
        try {
          const result = await rbRequest('/batches/' + encodeURIComponent(props.batchId) + '/check', { method: 'POST', body: {} });
          setCheck(result);
        } catch (error) {
          store.toast(error && error.message ? error.message : String(error), 'error');
        } finally {
          setChecking(false);
        }
      };

      if (loading && batch === null) return h('div', { className: 'rb-loading' }, '加载批次…');
      if (batch === null) return h(RbEmpty, { title: '批次不存在' });

      const plan = batch.plan;
      const toolbar = h('div', { className: 'rb-toolbar', style: { marginBottom: '12px' } },
        h(RbButton, { variant: 'link', onClick: props.onBack }, '← 返回批次'),
        h('span', { className: 'rb-card-title' }, batch.code + ' · ' + batch.month),
        h(RbChip, { tone: batch.status === 'planned' ? 'good' : 'warn' }, batch.status === 'planned' ? '已排产' : '待排产'),
        h('span', { style: { flex: 1 } }),
        h(RbButton, { variant: 'primary', disabled: busy, onClick: solve }, busy ? '计算中…' : (plan === null ? '开始排产' : '重新排产')),
        h(RbButton, {
          disabled: plan === null,
          onClick: () => window.open(API + '/batches/' + encodeURIComponent(batch.id) + '/export.csv', '_blank'),
        }, '导出 CSV'),
        h(RbButton, { disabled: plan === null || checking, onClick: runCheck }, checking ? '审查中…' : '证据链审查'),
        h(RbButton, { variant: 'danger', onClick: remove }, '删除'));

      if (plan === null) {
        return h('div', null, toolbar,
          h(RbEmpty, { title: '这个批次还没有排产', text: '点「开始排产」，按各片区目标金额倒推场次组合。' }));
      }

      const stats = h('div', { className: 'rb-stat-row' },
        h(RbStat, { label: '目标总额', value: rbMoney(plan.totalTarget) }),
        h(RbStat, { label: '已排总额', value: rbMoney(plan.totalPlanned), tone: plan.diff === 0 ? 'good' : 'warn' }),
        h(RbStat, { label: '差额', value: rbSignedMoney(plan.diff), tone: plan.diff === 0 ? 'good' : 'bad', hint: plan.diff === 0 ? '已平账' : '最接近解' }),
        h(RbStat, { label: '场次', value: String(plan.sessionCount) + ' 场' }),
        h(RbStat, { label: '覆盖主题', value: String(plan.byTheme.length) + ' 个' }));

      const warnings = plan.warnings && plan.warnings.length > 0
        ? h('div', { className: 'rb-warn' },
          h('strong', null, '要注意：'),
          h('ul', null, plan.warnings.map((warning, index) => h('li', { key: index }, warning))))
        : null;

      return h('div', null,
        toolbar,
        stats,
        warnings,
        check === null ? null : h(RbCheckResult, { check: check, onClose: () => setCheck(null) }),
        h('div', { className: 'rb-section-title' }, h('span', null, '片区汇总')),
        h(RbDistrictSummary, { plan: plan }),
        h('div', { className: 'rb-section-title' }, h('span', null, '主题汇总')),
        h(RbThemeSummary, { plan: plan }),
        h('div', { className: 'rb-section-title' },
          h('span', null, '场次清单（' + String(plan.sessionCount) + ' 场）'),
          h('span', { className: 'rb-muted' }, '导出后可交给财务')),
        h(RbSessionTable, { plan: plan }));
    }

    // ---------------------------------------------------------------------
    // 主题库
    // ---------------------------------------------------------------------
    function RbThemeRow(props) {
      const theme = props.theme;
      const update = props.update;
      const priceCell = h(RbInlineNumber, {
        value: theme.basePrice,
        onCommit: (value) => update({ basePrice: value }),
      });
      const peopleCell = h(RbInlineNumber, {
        value: theme.basePeople,
        min: 1,
        step: 1,
        onCommit: (value) => update({ basePeople: value }),
      });
      const extra = theme.perExtraPerson
        ? h('span', { className: 'rb-muted', style: { marginLeft: '6px' } }, '超员 +' + rbMoney(theme.perExtraPerson) + '/人')
        : null;
      const statusCell = theme.priceStatus === 'confirmed'
        ? h('span', null, h(RbChip, { tone: 'good' }, '已确认'), h(RbButton, { variant: 'link', onClick: () => update({ priceStatus: 'pending' }) }, '撤回'))
        : h('span', null, h(RbChip, { tone: 'bad' }, '待确认'), h(RbButton, { variant: 'link', onClick: () => update({ priceStatus: 'confirmed' }) }, '确认'));
      const nameCell = h('td', null,
        h('div', null, theme.name),
        theme.issues && theme.issues.length > 0 ? h('div', { className: 'rb-issues' }, theme.issues.join('；')) : null);

      return h('tr', { key: theme.id },
        h('td', { className: 'rb-mono rb-muted' }, String(theme.seq)),
        nameCell,
        h('td', { className: 'rb-num' }, priceCell),
        h('td', { className: 'rb-num' }, peopleCell),
        h('td', null,
          h(RbChip, { tone: theme.seasonal ? 'warn' : null }, theme.seasonal ? '节日限定' : '日常通用'),
          extra),
        h('td', null, statusCell));
    }

    function RbThemesView(props) {
      const store = props.store;
      const themes = store.state.themes || [];
      const standard = store.state.standard || null;
      const pending = themes.filter((theme) => theme.priceStatus !== 'confirmed').length;
      const derive = async () => {
        if (!window.confirm('从真实场次的历史证据重新推导材料标准，并替换当前标准？')) return;
        await store.call('/standard/derive', { method: 'POST', body: { confirm: true } }, '标准已按历史推导');
      };
      const standardLine = standard === null
        ? '尚未建立标准'
        : '来源：' + (standard.source === 'derived' ? '历史推导' : '默认') +
          ' · 样本 ' + String(standard.samples) + ' 场 · ' +
          (standard.notes && standard.notes.length > 0 ? standard.notes.join('；') : '无备注');
      const standardRows = standard === null
        ? []
        : standard.themes.map((item) => h('tr', { key: item.themeId },
          h('td', null, item.themeName),
          h('td', { className: 'rb-num' }, String(item.minPhotos) + ' 张'),
          h('td', { className: 'rb-num' }, String(item.minPeople) + ' 人'),
          h('td', { className: 'rb-muted' }, item.requiredKinds.map((kind) => kind.label).join('、')),
          h('td', { className: 'rb-num rb-muted' }, String(item.sampleCount) + ' 场')));
      const rows = themes.map((theme) => h(RbThemeRow, {
        key: theme.id,
        theme: theme,
        update: (patch) => store.call(
          '/themes/' + encodeURIComponent(theme.id),
          { method: 'PUT', body: patch },
          '已更新「' + theme.name + '」',
        ),
      }));
      const prices = (store.state.prices || []).map((price) => rbMoney(price)).join(' / ');
      return h('div', null,
        h('div', { className: 'rb-section-title' },
          h('span', null, '主题库（' + String(themes.length) + ' 个）'),
          h('span', { className: pending > 0 ? 'rb-chip-warn' : 'rb-muted' },
            pending > 0 ? String(pending) + ' 个价格待确认' : '价格已全部确认')),
        h('div', { className: 'rb-warn' },
          h('strong', null, '单价必须是 50 的整数倍。'),
          ' 现有档位：' + prices + '。改完单价后，已有批次需要重新排产。'),
        h('div', { className: 'rb-section-title' },
          h('span', null, '材料标准'),
          h(RbButton, { onClick: derive }, '从历史推导')),
        h('div', { className: 'rb-warn' },
          h('strong', null, '标准：'),
          standardLine),
        standardRows.length === 0 ? null : h(RbTable, {
          head: [
            { label: '主题' }, { label: '最少照片', num: true }, { label: '人数下限', num: true },
            { label: '必需材料' }, { label: '样本', num: true },
          ],
          rows: standardRows,
          style: { maxHeight: '26vh', marginBottom: '14px' },
        }),
        h('div', { className: 'rb-scroll' },
          h('table', { className: 'rb-table' },
            h('thead', null, h('tr', null,
              h('th', null, '#'),
              h('th', null, '主题'),
              h('th', { className: 'rb-num' }, '单价'),
              h('th', { className: 'rb-num' }, '基准人数'),
              h('th', null, '属性'),
              h('th', null, '价格状态'))),
            h('tbody', null, rows))));
    }

    // ---------------------------------------------------------------------
    // 片区
    // ---------------------------------------------------------------------
    function RbDistrictsView(props) {
      const store = props.store;
      const districts = store.state.districts || [];
      const total = districts.reduce((sum, district) => sum + (Number(district.monthlyTarget) || 0), 0);
      const rows = districts.map((district) => h('tr', { key: district.id },
        h('td', null, district.name),
        h('td', { className: 'rb-num' }, h(RbInlineNumber, {
          value: district.monthlyTarget,
          min: 0,
          onCommit: (value) => store.call(
            '/districts/' + encodeURIComponent(district.id),
            { method: 'PUT', body: { monthlyTarget: value } },
            '已更新「' + district.name + '」',
          ),
        })),
        h('td', { className: 'rb-num' }, String(district.branchCount || 0)),
        h('td', { className: 'rb-muted' }, district.note || '')));
      return h('div', null,
        h('div', { className: 'rb-section-title' },
          h('span', null, '片区与支行'),
          h('span', { className: 'rb-muted' }, '月度目标合计 ' + rbMoney(total))),
        h('div', { className: 'rb-warn' },
          h('strong', null, '当前是示例数据。'),
          ' 真实片区表（片区名、下辖支行、月度目标）拿到后，在这里改名称和目标。'),
        h(RbTable, {
          head: [{ label: '片区' }, { label: '月度目标', num: true }, { label: '支行数', num: true }, { label: '备注' }],
          rows: rows,
          style: { maxHeight: '60vh' },
        }));
    }

    // ---------------------------------------------------------------------
    // 素材库（只读索引）
    // ---------------------------------------------------------------------
    function RbAssetsView(props) {
      const store = props.store;
      const [summary, setSummary] = useState(null);
      const [dups, setDups] = useState(null);
      const [q, setQ] = useState('');
      const [items, setItems] = useState(null);
      const [busy, setBusy] = useState(false);

      useEffect(() => {
        rbRequest('/assets/summary').then(setSummary).catch(() => setSummary(null));
        rbRequest('/assets/duplicates').then(setDups).catch(() => setDups(null));
      }, []);

      const search = async () => {
        setBusy(true);
        try {
          const result = await rbRequest('/assets?q=' + encodeURIComponent(q) + '&limit=50');
          setItems(result.items);
        } catch (error) {
          store.toast(error && error.message ? error.message : String(error), 'error');
        } finally {
          setBusy(false);
        }
      };

      if (summary === null) return h('div', { className: 'rb-loading' }, '读取素材索引…');

      const monthFirst = summary.months.length > 0 ? summary.months[0].name : '—';
      const monthLast = summary.months.length > 0 ? summary.months[summary.months.length - 1].name : '—';
      const stats = [
        { label: '照片', value: String(summary.files) + ' 张' },
        { label: '体积', value: String(summary.totalMB) + ' MB' },
        { label: '时间跨度', value: monthFirst + ' ~ ' + monthLast },
        { label: '重复组', value: String(summary.duplicateGroups) + ' 组', tone: summary.duplicateGroups > 0 ? 'warn' : null },
        { label: '无时间', value: String((summary.timeSources || []).filter((item) => item.name === 'none').map((item) => item.count).join('') || 0) + ' 张' },
      ];
      const dupRows = (dups === null ? [] : dups.items).slice(0, 12).map((group, index) => h('tr', { key: 'dup' + String(index) },
        h('td', null, '#' + String(index + 1)),
        h('td', { className: 'rb-muted' }, String(group.length) + ' 个文件'),
        h('td', { className: 'rb-muted' }, group.map((rel) => String(rel).split('\\').slice(-2).join(' / ')).join('；'))));
      const itemRows = (items === null ? [] : items).map((item) => h('tr', { key: item.rel },
        h('td', { className: 'rb-muted' }, String(item.rel).split('\\').slice(-1)[0]),
        h('td', null, item.branch || '—'),
        h('td', null, item.theme || '—'),
        h('td', { className: 'rb-muted' }, item.takenAt === null ? '—' : rbTime(item.takenAt)),
        h('td', { className: 'rb-mono rb-muted' }, item.takenFrom || '—')));
      return h('div', null,
        h('div', { className: 'rb-section-title' }, h('span', null, '素材库（只读索引）')),
        h('div', { className: 'rb-stat-row' }, stats.map((item) => h(RbStat, { key: item.label, label: item.label, value: item.value, tone: item.tone }))),
        h('div', { className: 'rb-warn' },
          h('strong', null, '时间来源：'),
          (summary.timeSources || []).map((item) => item.name + ' ' + String(item.count)).join(' · '),
          '。这批照片没有可用的 EXIF 拍摄时间，时间来自文件名或目录，证据强度较弱。'),
        h('div', { className: 'rb-section-title' }, h('span', null, '按支行（Top）')),
        h(RbTable, {
          head: [{ label: '支行' }, { label: '张数', num: true }],
          rows: summary.topBranches.map((item) => h('tr', { key: item.name }, h('td', null, item.name), h('td', { className: 'rb-num' }, String(item.count)))),
          style: { maxHeight: '22vh', marginBottom: '12px' },
        }),
        h('div', { className: 'rb-section-title' }, h('span', null, '按主题（Top）')),
        h(RbTable, {
          head: [{ label: '主题' }, { label: '张数', num: true }],
          rows: summary.topThemes.map((item) => h('tr', { key: item.name }, h('td', null, item.name), h('td', { className: 'rb-num' }, String(item.count)))),
          style: { maxHeight: '22vh', marginBottom: '12px' },
        }),
        h('div', { className: 'rb-section-title' },
          h('span', null, '重复组（' + String(dups === null ? 0 : dups.groups) + ' 组 / ' + String(dups === null ? 0 : dups.files) + ' 文件）'),
          h('span', { className: 'rb-muted' }, '同一张图出现在多个目录')),
        h(RbTable, {
          head: [{ label: '组' }, { label: '文件数', num: true }, { label: '位置' }],
          rows: dupRows,
          style: { maxHeight: '26vh', marginBottom: '12px' },
        }),
        h('div', { className: 'rb-section-title' }, h('span', null, '检索')),
        h('div', { className: 'rb-toolbar', style: { marginBottom: '10px' } },
          h(RbInput, { value: q, onChange: setQ, placeholder: '支行 / 主题 / 文件名片段' }),
          h(RbButton, { variant: 'primary', disabled: busy, onClick: search }, busy ? '查询中…' : '搜索')),
        items === null ? null : h(RbTable, {
          head: [{ label: '文件' }, { label: '支行' }, { label: '主题' }, { label: '时间' }, { label: '来源' }],
          rows: itemRows,
          style: { maxHeight: '30vh' },
        }));
    }

    // ---------------------------------------------------------------------
    // 图标 + 根面板
    // ---------------------------------------------------------------------
    function RbNavIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M5 3.5h11.5L20 7v13.5H5z' }),
        h('path', { d: 'M16 3.5V7h4' }),
        h('path', { d: 'M8 11h8M8 14h5' }));
    }

    function RbRootPanel(props) {
      const t = typeof props.t === 'function' ? props.t : ((key) => key);
      const store = useRbStore(t);
      const [tab, setTab] = useState('batches');
      const [batchId, setBatchId] = useState(null);
      const state = store.state;

      const tabs = [
        { id: 'batches', label: '批次' },
        { id: 'themes', label: '主题库' },
        { id: 'assets', label: '素材库' },
        { id: 'districts', label: '片区' },
      ];

      let body;
      if (store.loading && state === null) {
        body = h('div', { className: 'rb-loading' }, '加载报账数据…');
      } else if (state === null) {
        body = h(RbEmpty, { title: '读取失败', text: store.error === null ? '没有数据' : String(store.error) },
          h('div', { style: { marginTop: '10px' } }, h(RbButton, { onClick: () => store.refresh() }, '重试')));
      } else if (tab === 'batches' && batchId !== null) {
        body = h(RbBatchDetail, { store: store, batchId: batchId, onBack: () => setBatchId(null) });
      } else if (tab === 'batches') {
        body = h(RbBatchesView, { store: store, onOpen: (id) => setBatchId(id) });
      } else if (tab === 'themes') {
        body = h(RbThemesView, { store: store });
      } else if (tab === 'assets') {
        body = h(RbAssetsView, { store: store });
      } else {
        body = h(RbDistrictsView, { store: store });
      }

      const counts = state === null ? null : state.counts;
      const subtitle = counts === null
        ? '正在加载…'
        : '主题 ' + String(counts.themes) + ' · 片区 ' + String(counts.districts) + ' · 支行 ' + String(counts.branches) + ' · 批次 ' + String(counts.batches);
      const tabButtons = tabs.map((item) => h('button', {
        key: item.id,
        type: 'button',
        className: rbClsx('rb-tab', tab === item.id ? 'rb-tab-active' : null),
        onClick: () => { setTab(item.id); setBatchId(null); },
      }, item.label));

      return h('div', { className: 'rb-root' },
        h('style', null, RB_STYLE),
        h('div', { className: 'rb-header' },
          h('div', { style: { minWidth: 0 } },
            h('div', { className: 'rb-title' }, h(RbNavIcon, { size: 17 }), '报账工作台'),
            h('div', { className: 'rb-sub' }, subtitle)),
          h('div', { className: 'rb-header-actions' },
            h(RbButton, { onClick: () => store.refresh(), title: '重新加载' }, '刷新'))),
        h('div', { className: 'rb-tabs' }, tabButtons),
        h('div', { className: 'rb-body' }, body),
        h(RbToastStack, { toasts: store.toasts }));
    }

    function RbNavEntry(props) {
      const t = typeof props.t === 'function' ? props.t : ((key) => key);
      const label = t('nav.label') === 'nav.label' ? '报账工作台' : t('nav.label');
      return h('button', {
        type: 'button',
        title: label,
        onClick: () => { try { props.openPanel('reimbursement'); } catch (_error) { /* ignore */ } },
        style: {
          display: 'inline-flex', alignItems: 'center', gap: '5px', height: '26px', padding: '0 9px',
          borderRadius: '999px', border: '.5px solid var(--dsw-alias-border-l1)',
          background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-secondary)',
          fontSize: '12px', lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit',
        },
      }, h(RbNavIcon, { size: 13 }), h('span', null, label));
    }
