(() => {
  'use strict';

  const STORAGE_KEYS = { transactions: 'spendwise_transactions_v1', theme: 'spendwise_theme_v1' };
  const CATEGORIES = {
    income: ['Salary', 'Freelancing', 'Business', 'Investments', 'Other Income'],
    expense: ['Food', 'Shopping', 'Travel', 'Bills', 'Entertainment', 'Health', 'Education', 'Other Expense']
  };
  const CATEGORY_ICONS = {
    Salary: 'briefcase-business', Freelancing: 'laptop', Business: 'store', Investments: 'chart-no-axes-combined',
    'Other Income': 'wallet', Food: 'utensils', Shopping: 'shopping-bag', Travel: 'plane',
    Bills: 'receipt', Entertainment: 'clapperboard', Health: 'heart-pulse', Education: 'graduation-cap',
    'Other Expense': 'circle-ellipsis'
  };
  const CHART_COLORS = ['#9186ef', '#69c6a4', '#f1b86a', '#e77e89', '#6eacd9', '#b38bd9', '#8dbb78', '#e39b69'];

  let transactions = [];
  let selectedType = 'expense';
  let editingId = null;
  let expenseChart = null;
  let monthlyChart = null;
  let toastTimer = null;

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  function formatCurrency(value) {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
  }

  function generateTransactionId() {
    return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `txn-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function loadTransactions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.transactions);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('Saved transaction data is not an array.');
      return parsed.filter((item) =>
        item && typeof item.id === 'string' && typeof item.title === 'string' &&
        Number.isFinite(Number(item.amount)) && Number(item.amount) > 0 &&
        ['income', 'expense'].includes(item.type) && typeof item.category === 'string' &&
        typeof item.date === 'string'
      ).map((item) => ({
        id: item.id, title: item.title, amount: Number(item.amount), type: item.type,
        category: item.category, date: item.date,
        paymentMethod: item.paymentMethod || 'UPI'
      }));
    } catch (error) {
      console.error('Unable to load transactions:', error);
      showToast('Saved data could not be read. Your original browser data was left unchanged.', 'error');
      return [];
    }
  }

  function saveTransactions() {
    try {
      localStorage.setItem(STORAGE_KEYS.transactions, JSON.stringify(transactions));
      return true;
    } catch (error) {
      console.error('Unable to save transactions:', error);
      showToast('Could not save data. Check your browser storage settings.', 'error');
      return false;
    }
  }

  function getMonthKey(date) { return date.slice(0, 7); }
  function getSelectedMonth() { return $('#dashboardMonth').value || getMonthKey(new Date().toISOString()); }
  function transactionsForMonth(month) { return transactions.filter((item) => getMonthKey(item.date) === month); }

  function calculateSummary(items) {
    const income = items.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0);
    const expenses = items.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0);
    const balance = income - expenses;
    return { income, expenses, balance, savingsRate: income > 0 ? (balance / income) * 100 : 0 };
  }

  function updateDashboard() {
    const monthItems = transactionsForMonth(getSelectedMonth());
    const monthSummary = calculateSummary(monthItems);
    const allSummary = calculateSummary(transactions);
    $('#totalBalance').textContent = formatCurrency(allSummary.balance);
    $('#totalIncome').textContent = formatCurrency(monthSummary.income);
    $('#totalExpenses').textContent = formatCurrency(monthSummary.expenses);
    $('#netSavings').textContent = formatCurrency(monthSummary.balance);
    $('#savingsRate').textContent = `${monthSummary.savingsRate.toFixed(1)}% savings rate`;
    renderExpenseChart(monthItems);
    renderMonthlyChart();
    renderRecentTransactions();
  }

  function formatDate(dateString) {
    const date = new Date(`${dateString}T00:00:00`);
    return Number.isNaN(date.getTime()) ? dateString : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  function renderExpenseChart(items) {
    const grouped = {};
    items.filter((item) => item.type === 'expense').forEach((item) => {
      grouped[item.category] = (grouped[item.category] || 0) + item.amount;
    });
    const labels = Object.keys(grouped);
    const values = labels.map((label) => grouped[label]);
    const empty = labels.length === 0;
    $('#expenseChartEmpty').classList.toggle('visible', empty);
    $('#expenseLegend').innerHTML = '';
    if (expenseChart) { expenseChart.destroy(); expenseChart = null; }
    if (empty) return;

    expenseChart = new Chart($('#expenseChart'), {
      type: 'doughnut',
      data: { labels, datasets: [{ data: values, backgroundColor: labels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]), borderWidth: 3, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(), hoverOffset: 5 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '70%',
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (context) => ` ${context.label}: ${formatCurrency(context.raw)}` } }
        }
      }
    });
    labels.forEach((label, index) => {
      const node = document.createElement('span');
      node.className = 'legend-item';
      node.innerHTML = `<span class="legend-color" style="background:${CHART_COLORS[index % CHART_COLORS.length]}"></span><span>${escapeHTML(label)}</span>`;
      $('#expenseLegend').appendChild(node);
    });
  }

  function renderMonthlyChart() {
    const current = new Date();
    const months = [];
    for (let offset = 5; offset >= 0; offset--) {
      const date = new Date(current.getFullYear(), current.getMonth() - offset, 1);
      months.push({ key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, label: new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(date) });
    }
    const incomeData = months.map(({ key }) => calculateSummary(transactionsForMonth(key)).income);
    const expenseData = months.map(({ key }) => calculateSummary(transactionsForMonth(key)).expenses);
    const hasData = incomeData.some((v) => v > 0) || expenseData.some((v) => v > 0);
    $('#monthlyChartEmpty').classList.toggle('visible', !hasData);
    if (monthlyChart) { monthlyChart.destroy(); monthlyChart = null; }
    if (!hasData) return;
    monthlyChart = new Chart($('#monthlyChart'), {
      type: 'bar',
      data: { labels: months.map((m) => m.label), datasets: [
        { label: 'Income', data: incomeData, backgroundColor: '#69c6a4', borderRadius: 5, maxBarThickness: 19 },
        { label: 'Expenses', data: expenseData, backgroundColor: '#9186ef', borderRadius: 5, maxBarThickness: 19 }
      ] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => `${context.dataset.label}: ${formatCurrency(context.raw)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: getCSS('--muted'), font: { family: 'DM Sans', size: 10 } }, border: { display: false } },
          y: { beginAtZero: true, grid: { color: getCSS('--border') }, ticks: { color: getCSS('--muted'), font: { family: 'DM Sans', size: 9 }, callback: (value) => compactRupees(value) }, border: { display: false } }
        }
      }
    });
  }

  function compactRupees(value) {
    if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
    if (value >= 1000) return `₹${(value / 1000).toFixed(0)}k`;
    return `₹${value}`;
  }
  function getCSS(variable) { return getComputedStyle(document.documentElement).getPropertyValue(variable).trim(); }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  function transactionRow(item, compact = false) {
    const icon = CATEGORY_ICONS[item.category] || 'circle-dollar-sign';
    const amountClass = item.type === 'income' ? 'amount-income' : 'amount-expense';
    const amountPrefix = item.type === 'income' ? '+' : '−';
    const actions = `<div class="row-actions"><button class="row-action" data-action="edit" data-id="${escapeHTML(item.id)}" aria-label="Edit ${escapeHTML(item.title)}" title="Edit"><i data-lucide="pencil"></i></button><button class="row-action delete" data-action="delete" data-id="${escapeHTML(item.id)}" aria-label="Delete ${escapeHTML(item.title)}" title="Delete"><i data-lucide="trash-2"></i></button></div>`;
    if (compact) {
      return `<tr>
        <td><div class="transaction-name"><span class="transaction-symbol ${item.type}-symbol"><i data-lucide="${icon}"></i></span>${escapeHTML(item.title)}</div></td>
        <td><span class="category-pill">${escapeHTML(item.category)}</span></td>
        <td>${formatDate(item.date)}</td><td>${escapeHTML(item.paymentMethod)}</td>
        <td class="${amountClass}">${amountPrefix}${formatCurrency(item.amount)}</td><td>${actions}</td>
      </tr>`;
    }
    return `<tr>
      <td><div class="transaction-name"><span class="transaction-symbol ${item.type}-symbol"><i data-lucide="${icon}"></i></span>${escapeHTML(item.title)}</div></td>
      <td><span class="category-pill">${escapeHTML(item.category)}</span></td>
      <td>${formatDate(item.date)}</td><td>${escapeHTML(item.paymentMethod)}</td>
      <td><span class="type-pill ${item.type}">${item.type === 'income' ? 'Income' : 'Expense'}</span></td>
      <td class="${amountClass}">${amountPrefix}${formatCurrency(item.amount)}</td><td>${actions}</td>
    </tr>`;
  }

  function renderRecentTransactions() {
    const latest = [...transactions].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 5);
    $('#recentTableBody').innerHTML = latest.map((item) => transactionRow(item, true)).join('');
    $('#recentEmpty').classList.toggle('hidden', latest.length > 0);
    $('.recent-panel .table-wrap').classList.toggle('hidden', latest.length === 0);
    refreshIcons();
  }

  function getFilteredTransactions() {
    const query = $('#searchInput').value.trim().toLowerCase();
    const type = $('#typeFilter').value;
    const category = $('#categoryFilter').value;
    const month = $('#monthFilter').value;
    return [...transactions].filter((item) => {
      const matchesQuery = !query || item.title.toLowerCase().includes(query) || item.category.toLowerCase().includes(query);
      const matchesType = type === 'all' || item.type === type;
      const matchesCategory = category === 'all' || item.category === category;
      const matchesMonth = !month || getMonthKey(item.date) === month;
      return matchesQuery && matchesType && matchesCategory && matchesMonth;
    }).sort((a, b) => b.date.localeCompare(a.date));
  }

  function renderTransactions() {
    const filtered = getFilteredTransactions();
    $('#transactionsTableBody').innerHTML = filtered.map((item) => transactionRow(item)).join('');
    $('#transactionsEmpty').classList.toggle('hidden', filtered.length > 0);
    $('.transactions-panel .table-wrap').classList.toggle('hidden', filtered.length === 0);
    $('#transactionsEmptyTitle').textContent = transactions.length ? 'No matching transactions' : 'No transactions yet';
    $('#transactionsEmptyText').textContent = transactions.length ? 'Try changing your filters or search for something else.' : 'Add your first income or expense to start tracking.';
    $('#transactionCount').textContent = `${filtered.length} ${filtered.length === 1 ? 'transaction' : 'transactions'}`;
    refreshIcons();
  }

  function populateCategorySelects() {
    $('#categoryInput').innerHTML = '';
    CATEGORIES[selectedType].forEach((category) => $('#categoryInput').add(new Option(category, category)));
    const current = $('#categoryFilter').value || 'all';
    const all = [...CATEGORIES.income, ...CATEGORIES.expense];
    $('#categoryFilter').innerHTML = '<option value="all">All categories</option>';
    all.forEach((category) => $('#categoryFilter').add(new Option(category, category)));
    $('#categoryFilter').value = all.includes(current) ? current : 'all';
  }

  function setTransactionType(type) {
    selectedType = type;
    $$('.type-option').forEach((button) => button.classList.toggle('active', button.dataset.type === type));
    populateCategorySelects();
  }

  function openTransactionModal(item = null) {
    editingId = item ? item.id : null;
    $('#transactionForm').reset();
    $('#modalTitle').textContent = item ? 'Edit transaction' : 'Add transaction';
    $('#saveTransactionBtn').innerHTML = `<i data-lucide="check"></i> ${item ? 'Update transaction' : 'Save transaction'}`;
    setTransactionType(item?.type || 'expense');
    $('#titleInput').value = item?.title || '';
    $('#amountInput').value = item?.amount ?? '';
    $('#dateInput').value = item?.date || new Date().toISOString().slice(0, 10);
    $('#paymentInput').value = item?.paymentMethod || 'UPI';
    if (item) $('#categoryInput').value = item.category;
    $('#formError').classList.add('hidden');
    $('#transactionModal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    refreshIcons();
    setTimeout(() => $('#titleInput').focus(), 50);
  }

  function closeTransactionModal() {
    $('#transactionModal').classList.add('hidden');
    document.body.style.overflow = '';
    editingId = null;
  }

  function addTransaction(data) {
    transactions.push({ id: generateTransactionId(), ...data });
    if (!saveTransactions()) { transactions.pop(); return; }
    afterDataChange('Transaction added successfully.');
  }

  function editTransaction(id, data) {
    const index = transactions.findIndex((item) => item.id === id);
    if (index < 0) return;
    const previous = transactions[index];
    transactions[index] = { ...previous, ...data, id };
    if (!saveTransactions()) { transactions[index] = previous; return; }
    afterDataChange('Transaction updated successfully.');
  }

  function deleteTransaction(id) {
    const item = transactions.find((transaction) => transaction.id === id);
    if (!item) return;
    if (!window.confirm(`Delete "${item.title}"? This action cannot be undone.`)) return;
    const previous = transactions;
    transactions = transactions.filter((transaction) => transaction.id !== id);
    if (!saveTransactions()) { transactions = previous; return; }
    afterDataChange('Transaction deleted.');
  }

  function afterDataChange(message) {
    updateDashboard();
    renderTransactions();
    showToast(message);
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    const title = $('#titleInput').value.trim();
    const amount = Number($('#amountInput').value);
    const category = $('#categoryInput').value;
    const date = $('#dateInput').value;
    const paymentMethod = $('#paymentInput').value;
    if (!title) return showFormError('Please enter a transaction title.');
    if (!Number.isFinite(amount) || amount <= 0) return showFormError('Amount must be greater than zero.');
    if (!category) return showFormError('Please select a category.');
    if (!date || Number.isNaN(new Date(`${date}T00:00:00`).getTime())) return showFormError('Please select a valid date.');
    const data = { title, amount, type: selectedType, category, date, paymentMethod };
    if (editingId) editTransaction(editingId, data);
    else addTransaction(data);
    if (!$('#formError').classList.contains('hidden')) return;
    closeTransactionModal();
  }

  function showFormError(message) {
    $('#formError').textContent = message;
    $('#formError').classList.remove('hidden');
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'error' : ''}`;
    toast.innerHTML = `<i data-lucide="${type === 'error' ? 'alert-circle' : 'check-circle-2'}"></i><span>${escapeHTML(message)}</span>`;
    $('#toastContainer').appendChild(toast);
    refreshIcons();
    window.setTimeout(() => toast.remove(), 3200);
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(STORAGE_KEYS.theme, theme); } catch (error) { console.warn('Theme preference could not be saved.', error); }
    const dark = theme === 'dark';
    $('#topThemeBtn').innerHTML = `<i data-lucide="${dark ? 'sun' : 'moon'}"></i>`;
    $('#topThemeBtn').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    $('#settingsThemeText').textContent = dark ? 'Dark mode' : 'Light mode';
    refreshIcons();
    if (expenseChart || monthlyChart) updateDashboard();
  }

  function toggleTheme() {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }

  function navigate(page) {
    const pages = { dashboard: 'Dashboard', transactions: 'Transactions', settings: 'Settings' };
    if (!pages[page]) return;
    $$('.page-section').forEach((section) => section.classList.remove('active'));
    $(`#${page}Page`).classList.add('active');
    $$('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.page === page));
    $('#breadcrumbCurrent').textContent = pages[page];
    if (page === 'transactions') renderTransactions();
    closeSidebar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openSidebar() {
    $('#sidebar').classList.add('open');
    $('#sidebarOverlay').classList.add('visible');
    $('#sidebarOverlay').classList.remove('hidden');
  }
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#sidebarOverlay').classList.remove('visible');
    $('#sidebarOverlay').classList.add('hidden');
  }

  function initializeMonthSelect() {
    const now = new Date();
    const select = $('#dashboardMonth');
    for (let offset = 0; offset < 18; offset++) {
      const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      select.add(new Option(new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(date), value));
    }
    select.value = getMonthKey(now.toISOString());
  }

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function initializeEventListeners() {
    $$('.nav-link').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.page)));
    ['#topAddBtn', '#dashboardAddBtn', '#transactionsAddBtn', '#emptyAddBtn'].forEach((selector) => $(selector).addEventListener('click', () => openTransactionModal()));
    $('#viewAllBtn').addEventListener('click', () => navigate('transactions'));
    $('#closeModalBtn').addEventListener('click', closeTransactionModal);
    $('#cancelModalBtn').addEventListener('click', closeTransactionModal);
    $('#transactionModal').addEventListener('click', (event) => { if (event.target === $('#transactionModal')) closeTransactionModal(); });
    $('#transactionForm').addEventListener('submit', handleFormSubmit);
    $$('.type-option').forEach((button) => button.addEventListener('click', () => setTransactionType(button.dataset.type)));
    $('#topThemeBtn').addEventListener('click', toggleTheme);
    $('#settingsThemeBtn').addEventListener('click', toggleTheme);
    $('#dashboardMonth').addEventListener('change', updateDashboard);
    ['#searchInput', '#typeFilter', '#categoryFilter', '#monthFilter'].forEach((selector) => $(selector).addEventListener(selector === '#searchInput' ? 'input' : 'change', renderTransactions));
    $('#resetFiltersBtn').addEventListener('click', () => {
      $('#searchInput').value = ''; $('#typeFilter').value = 'all'; $('#categoryFilter').value = 'all'; $('#monthFilter').value = '';
      renderTransactions();
    });
    document.addEventListener('click', (event) => {
      const actionButton = event.target.closest('[data-action]');
      if (!actionButton) return;
      const { action, id } = actionButton.dataset;
      const item = transactions.find((transaction) => transaction.id === id);
      if (action === 'edit' && item) openTransactionModal(item);
      if (action === 'delete') deleteTransaction(id);
    });
    $('#clearDataBtn').addEventListener('click', () => {
      if (!transactions.length) return showToast('There is no transaction data to clear.');
      if (!window.confirm('Clear all saved transactions? This cannot be undone.')) return;
      const previous = transactions;
      transactions = [];
      if (!saveTransactions()) { transactions = previous; return; }
      updateDashboard(); renderTransactions(); showToast('All transaction data cleared.');
    });
    $('#mobileMenuBtn').addEventListener('click', openSidebar);
    $('#sidebarOverlay').addEventListener('click', closeSidebar);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeTransactionModal(), closeSidebar();
    });
  }

  function initializeApp() {
    transactions = loadTransactions();
    let savedTheme = 'light';
    try {
      const storedTheme = localStorage.getItem(STORAGE_KEYS.theme);
      if (storedTheme === 'dark' || storedTheme === 'light') savedTheme = storedTheme;
    } catch (error) { console.warn('Theme preference could not be read.', error); }
    document.documentElement.dataset.theme = savedTheme;
    initializeMonthSelect();
    populateCategorySelects();
    $('#todayLabel').textContent = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
    initializeEventListeners();
    setTheme(savedTheme);
    updateDashboard();
    renderTransactions();
    refreshIcons();
  }

  document.addEventListener('DOMContentLoaded', initializeApp, { once: true });
})();