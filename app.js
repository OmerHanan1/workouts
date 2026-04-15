// Workout Tracker App

// Google Sheets API URL
const SHEETS_API = 'https://script.google.com/macros/s/AKfycbwLqBn0P7g3_E1qgMd6T4e7t-YEkyzjJhOdVdRaQHPRqaOzV1W8HYxyZgrOA7dFe4EH/exec';

// DOM Elements
const navBtns = document.querySelectorAll('.nav-btn');
const pages = document.querySelectorAll('.page');
const exerciseSelect = document.getElementById('exercise-select');
const workoutForm = document.getElementById('workout-form');
const logDate = document.getElementById('log-date');
const logWeight = document.getElementById('log-weight');
const logSets = document.getElementById('log-sets');
const logReps = document.getElementById('log-reps');
const logNotes = document.getElementById('log-notes');
const historyBody = document.getElementById('history-body');
const prValue = document.getElementById('pr-value');
const exportBtn = document.getElementById('export-btn');
const importInput = document.getElementById('import-input');

// Chart instance
let progressChart = null;

// Storage key for local cache
const STORAGE_KEY = 'workout-tracker-data';

// In-memory data cache
let dataCache = {};

// Initialize app
async function init() {
    // Set default date to today
    logDate.value = new Date().toISOString().split('T')[0];

    // Event listeners
    navBtns.forEach(btn => {
        btn.addEventListener('click', () => switchPage(btn.dataset.page));
    });

    exerciseSelect.addEventListener('change', renderExerciseData);
    workoutForm.addEventListener('submit', handleFormSubmit);
    exportBtn.addEventListener('click', exportData);
    importInput.addEventListener('change', importData);

    // Load data from local cache first (fast)
    dataCache = getLocalData();
    renderExerciseData();

    // Then sync from Google Sheets (slower but authoritative)
    await syncFromSheets();
}

// Switch between pages
function switchPage(pageName) {
    navBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.page === pageName);
    });
    pages.forEach(page => {
        page.classList.toggle('active', page.id === `${pageName}-page`);
    });
}

// Get data from localStorage (cache)
function getLocalData() {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : {};
}

// Save data to localStorage (cache)
function saveLocalData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// Sync data from Google Sheets
async function syncFromSheets() {
    try {
        showToast('Syncing...', '');
        const response = await fetch(`${SHEETS_API}?action=get`);
        const data = await response.json();

        if (data.error) {
            throw new Error(data.error);
        }

        // Update cache
        dataCache = data;
        saveLocalData(data);

        // Recalculate PRs for all exercises
        Object.keys(dataCache).forEach(exercise => {
            if (dataCache[exercise] && dataCache[exercise].length > 0) {
                dataCache[exercise].sort((a, b) => new Date(b.date) - new Date(a.date));
                recalculatePRs(dataCache[exercise]);
            }
        });

        renderExerciseData();
        showToast('Synced!', 'success');
    } catch (error) {
        console.error('Sync error:', error);
        showToast('Using offline data', 'error');
    }
}

// Add entry to Google Sheets
async function addToSheets(entry, exercise) {
    try {
        const data = {
            exercise: exercise,
            date: entry.date,
            weight: entry.weight,
            sets: entry.sets,
            reps: entry.reps,
            notes: entry.notes
        };

        const response = await fetch(`${SHEETS_API}?action=add&data=${encodeURIComponent(JSON.stringify(data))}`);
        const result = await response.json();

        if (result.error) {
            throw new Error(result.error);
        }

        return result.id;
    } catch (error) {
        console.error('Add error:', error);
        showToast('Saved locally only', 'error');
        return null;
    }
}

// Delete entry from Google Sheets
async function deleteFromSheets(id) {
    try {
        const response = await fetch(`${SHEETS_API}?action=delete&id=${id}`);
        const result = await response.json();

        if (result.error) {
            throw new Error(result.error);
        }

        return true;
    } catch (error) {
        console.error('Delete error:', error);
        return false;
    }
}

// Get entries for current exercise
function getExerciseEntries() {
    const exercise = exerciseSelect.value;
    return dataCache[exercise] || [];
}

// Handle form submission
async function handleFormSubmit(e) {
    e.preventDefault();

    const exercise = exerciseSelect.value;
    const entries = getExerciseEntries();
    const weight = parseFloat(logWeight.value);

    // Check if this is a PR
    const currentMax = entries.length > 0
        ? Math.max(...entries.map(entry => entry.weight))
        : 0;
    const isPR = weight > currentMax;

    const newEntry = {
        id: Date.now(),
        date: logDate.value,
        weight: weight,
        sets: parseInt(logSets.value),
        reps: parseInt(logReps.value),
        notes: logNotes.value.trim(),
        isPR: isPR
    };

    // Add to local cache immediately
    if (!dataCache[exercise]) {
        dataCache[exercise] = [];
    }
    dataCache[exercise].push(newEntry);
    dataCache[exercise].sort((a, b) => new Date(b.date) - new Date(a.date));
    recalculatePRs(dataCache[exercise]);
    saveLocalData(dataCache);

    // Reset form (keep date)
    logWeight.value = '';
    logSets.value = '';
    logReps.value = '';
    logNotes.value = '';

    // Re-render immediately
    renderExerciseData();

    // Show toast
    if (isPR) {
        showToast('New Personal Record!', 'success');
    } else {
        showToast('Saving...', '');
    }

    // Save to Google Sheets in background
    const sheetsId = await addToSheets(newEntry, exercise);
    if (sheetsId) {
        // Update ID from sheets
        const entry = dataCache[exercise].find(e => e.id === newEntry.id);
        if (entry) {
            entry.id = sheetsId;
            saveLocalData(dataCache);
        }
        if (!isPR) {
            showToast('Workout logged!', 'success');
        }
    }
}

// Recalculate which entries are PRs
function recalculatePRs(entries) {
    if (entries.length === 0) return;

    // Reset all PRs
    entries.forEach(entry => entry.isPR = false);

    // Find max weight
    const maxWeight = Math.max(...entries.map(entry => entry.weight));

    // Mark the first (most recent) entry with max weight as PR
    const prEntry = entries.find(entry => entry.weight === maxWeight);
    if (prEntry) {
        prEntry.isPR = true;
    }
}

// Delete an entry
async function deleteEntry(id) {
    const exercise = exerciseSelect.value;

    // Remove from local cache immediately
    dataCache[exercise] = dataCache[exercise].filter(entry => entry.id !== id);
    recalculatePRs(dataCache[exercise]);
    saveLocalData(dataCache);
    renderExerciseData();

    // Delete from Google Sheets in background
    const success = await deleteFromSheets(id);
    if (success) {
        showToast('Entry deleted', 'success');
    } else {
        showToast('Deleted locally', 'error');
    }
}

// Render exercise data (history, chart, PR)
function renderExerciseData() {
    const entries = getExerciseEntries();

    renderHistory(entries);
    renderChart(entries);
    renderPR(entries);
}

// Render history table
function renderHistory(entries) {
    historyBody.innerHTML = '';

    entries.forEach(entry => {
        const tr = document.createElement('tr');
        if (entry.isPR) {
            tr.classList.add('is-pr');
        }

        const formattedDate = new Date(entry.date).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric'
        });

        tr.innerHTML = `
            <td>${formattedDate}</td>
            <td><strong>${entry.weight}</strong> kg</td>
            <td>${entry.sets}</td>
            <td>${entry.reps}</td>
            <td class="notes-cell" title="${escapeHtml(entry.notes)}">${escapeHtml(entry.notes) || '-'}</td>
            <td>
                <button class="delete-btn" onclick="deleteEntry(${entry.id})" title="Delete">
                    &times;
                </button>
            </td>
        `;

        historyBody.appendChild(tr);
    });
}

// Render progress chart
function renderChart(entries) {
    const ctx = document.getElementById('progress-chart').getContext('2d');

    // Sort by date for chart (oldest first)
    const sortedEntries = [...entries].sort((a, b) => new Date(a.date) - new Date(b.date));

    const labels = sortedEntries.map(entry => {
        return new Date(entry.date).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric'
        });
    });

    const weights = sortedEntries.map(entry => entry.weight);

    // Destroy existing chart if it exists
    if (progressChart) {
        progressChart.destroy();
    }

    progressChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Weight (kg)',
                data: weights,
                borderColor: '#4f46e5',
                backgroundColor: 'rgba(79, 70, 229, 0.1)',
                borderWidth: 2,
                fill: true,
                tension: 0.3,
                pointBackgroundColor: sortedEntries.map(entry =>
                    entry.isPR ? '#f59e0b' : '#4f46e5'
                ),
                pointRadius: sortedEntries.map(entry =>
                    entry.isPR ? 6 : 4
                ),
                pointBorderColor: sortedEntries.map(entry =>
                    entry.isPR ? '#f59e0b' : '#4f46e5'
                )
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        afterLabel: function(context) {
                            const entry = sortedEntries[context.dataIndex];
                            let text = `${entry.sets} sets x ${entry.reps} reps`;
                            if (entry.isPR) {
                                text += ' (PR!)';
                            }
                            return text;
                        }
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: false,
                    ticks: {
                        callback: function(value) {
                            return value + ' kg';
                        }
                    }
                },
                x: {
                    ticks: {
                        maxRotation: 45,
                        minRotation: 45
                    }
                }
            }
        }
    });
}

// Render PR display
function renderPR(entries) {
    if (entries.length === 0) {
        prValue.textContent = '--';
        return;
    }

    const maxWeight = Math.max(...entries.map(entry => entry.weight));
    prValue.textContent = `${maxWeight} kg`;
}

// Export data to JSON
function exportData() {
    const dataStr = JSON.stringify(dataCache, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `workout-data-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Data exported!', 'success');
}

// Import data from JSON
function importData(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(event) {
        try {
            const importedData = JSON.parse(event.target.result);

            // Validate data structure
            if (typeof importedData !== 'object') {
                throw new Error('Invalid data format');
            }

            // Merge with existing data
            dataCache = { ...dataCache, ...importedData };
            saveLocalData(dataCache);
            renderExerciseData();

            showToast('Data imported! Manual sync to Sheets needed.', 'success');
        } catch (error) {
            showToast('Invalid JSON file', 'error');
        }
    };
    reader.readAsText(file);

    // Reset file input
    e.target.value = '';
}

// Show toast notification
function showToast(message, type = '') {
    // Remove existing toasts
    const existingToast = document.querySelector('.toast');
    if (existingToast) {
        existingToast.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
        toast.remove();
    }, 2500);
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Make deleteEntry available globally
window.deleteEntry = deleteEntry;

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', init);
