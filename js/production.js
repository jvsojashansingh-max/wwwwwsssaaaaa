/**
 * PRODUCTION TAB LOGIC
 * Handles production entry, machine groups, and recording production.
 */

(function () {
    // Expose functions globally as they are called by inline HTML event handlers
    window.renderProductionEntryTab = renderProductionEntryTab;
    window.toggleProductionGroup = toggleProductionGroup;
    window.setProductionFilter = setProductionFilter;
    window.recordProduction = recordProduction;
    window.addOneBag = addOneBag;
    window.resetClicker = resetClicker;

    // Local state for production filter
    let productionFilter = localStorage.getItem('productionFilter') || 'All';

    // Helper: Find stock key by trying all mutations (ID, Name, Trimmed, Case-insensitive)
    function findMatchingInventoryKey(stageInventory, sizeId) {
        if (!stageInventory) return null;

        // 1. Direct ID match
        if (stageInventory[sizeId]) return sizeId; // Fast path

        const targetName = App.utils.resolveSizeName(sizeId).trim().toLowerCase();

        // 2. Scan all keys
        const keys = Object.keys(stageInventory);
        for (const key of keys) {
            // A. Exact Name match (common legay)
            if (key === App.utils.resolveSizeName(sizeId)) return key;

            // B. Trimmed/Case match
            const keyName = App.utils.resolveSizeName(key).trim().toLowerCase();
            if (keyName === targetName) return key;

            // C. Direct Trim match (if key is "6x19 CSKP ")
            if (key.trim().toLowerCase() === targetName) return key;
        }
        return null;
    }

    function ensureHeaderWireAvailable(machine, requiredQty) {
        const wireSizeId = machine.wire_size_id || machine.wireSizeId || '';
        if (!wireSizeId) {
            alert(`⚠️ Set a wire size for ${getMachineDisplayName(machine)} in Size Control before recording production.`);
            return { ok: false };
        }
        const wireInv = (App.state.inventory && App.state.inventory['Wire']) || {};
        const rawItem = wireInv[wireSizeId];
        const available = (typeof rawItem === 'object' ? rawItem.qty : parseFloat(rawItem)) || 0;
        if (available < requiredQty) {
            alert(`⚠️ Insufficient Raw Wire for ${getMachineDisplayName(machine)}\nWire: ${App.utils.resolveSizeName(wireSizeId)}\nRequired: ${requiredQty} Bags\nAvailable: ${available} Bags`);
            return { ok: false };
        }
        return { ok: true, wireSizeId, available };
    }

    // Render Production Entry Tab with Grouped Machines
    function renderProductionEntryTab() {
        const container = document.getElementById('production-entry-grid');
        if (!container) return;
        container.innerHTML = '';
        container.className = ''; // Remove grid class

        // Safe init
        if (!App.state.machines) App.state.machines = [];
        if (!App.state.machineDailyTotals) App.state.machineDailyTotals = {};

        const machineGroups = [
            { name: 'Header Machines', type: 'Header' },
            { name: 'SDS Machines', type: 'SDS' },
            { name: 'Rolling Machines', type: 'Rolling' },
            { name: 'Hardening Furnace', type: 'Furnace' },
            { name: 'Tampering Machine', type: 'Tampering' },
            { name: 'Plating Machines', type: 'Plating' }
        ];

        const roleAllowedTypes = getCurrentRoleMachineTypes(); // null => no restriction
        let renderedAnyGroup = false;

        machineGroups.forEach(group => {
            // Existing UI filter
            if (productionFilter !== 'All' && group.type !== productionFilter) return;

            // New: role-based filter
            if (roleAllowedTypes && !roleAllowedTypes.includes(group.type)) return;

            const groupMachines = App.state.machines.filter(m => {
                return (m.machine_type || m.type) === group.type;
            });
            if (groupMachines.length === 0) return;

            renderedAnyGroup = true;

            const sectionDiv = document.createElement('div');
            sectionDiv.className = 'machine-group-section production-new';
            sectionDiv.style = 'margin-bottom: var(--space-24);';

            sectionDiv.innerHTML = `
                <div class="machine-group-header" style="display: flex; align-items: center; gap: var(--space-12); margin-bottom: var(--space-16); cursor: pointer;" onclick="toggleProductionGroup('${group.type}')">
                    <span class="group-toggle-icon" id="prod-toggle-${group.type}" style="font-size: var(--font-size-lg); transition: transform var(--duration-normal);">▼</span>
                    <h3 style="margin: 0; color: var(--color-primary);">${group.name} (${groupMachines.length})</h3>
                </div>
                <div class="machine-group-content" id="prod-content-${group.type}" style="display: block;">
                    <div class="machine-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-16);">
                        ${groupMachines.map(machine => `
                            <div class="machine-card">
                                <div class="machine-header">
                                    <span class="machine-name">${getMachineDisplayName(machine)}</span>
                                    <span class="status ${(machine.status || 'Idle').toLowerCase()}">${machine.status || 'Idle'}</span>
                                </div>
                                
                                <div style="margin-bottom: var(--space-12); font-size: var(--font-size-sm); color: var(--color-text-secondary);">
                                    Current Size: <strong id="current-size-${machine.id}">${App.utils.resolveSizeName(getMachineSizeId(machine))}</strong><br>
                                    Today's Total: <strong id="total-${machine.id}" style="color: var(--color-primary); font-size: var(--font-size-lg);">${machine.dailyProduction || 0} bags</strong>
                                </div>
                                
                                <div class="production-input">
                                    <div style="flex: 1;">
                                        <label class="form-label">Bags Since Last Reading:</label>
                                        <input type="number" class="form-control" id="${machine.id}-bags" 
                                               placeholder="Enter bag count" min="0">
                                    </div>
                                    <button class="prod-action-btn" onclick="recordProduction('${machine.id}')">Record</button>
                                    <button class="prod-action-btn secondary" onclick="resetClicker('${machine.id}')">Reset</button>
                                    <button class="prod-action-btn ghost" onclick="addOneBag('${machine.id}')">+1</button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;

            container.appendChild(sectionDiv);
        });

        if (!renderedAnyGroup) {
            container.innerHTML = '<p style="color:#ccc;">No machines available for your role / filters.</p>';
        }
    }

    // Toggle production group visibility
    function toggleProductionGroup(groupType) {
        const content = document.getElementById(`prod-content-${groupType}`);
        const icon = document.getElementById(`prod-toggle-${groupType}`);
        if (!content || !icon) {
            console.warn('toggleProductionGroup: missing DOM nodes for', groupType);
            return;
        }

        if (content.style.display === 'none') {
            content.style.display = 'block';
            icon.textContent = '▼';
            icon.style.transform = 'rotate(0deg)';
        } else {
            content.style.display = 'none';
            icon.textContent = '▶';
            icon.style.transform = 'rotate(-90deg)';
        }
    }

    function setProductionFilter(type) {
        productionFilter = type;
        try { localStorage.setItem('productionFilter', type); } catch (e) { }
        const select = document.getElementById('productionFilterSelect');
        if (select) select.value = type;
        renderProductionEntryTab();
    }

    // Helper: Update UI for BOTH tabs simultaneously
    function updateMachineUI(machineId, newTotal, inputIdToClear = null) {
        // Update Old Tab
        const totalEl = document.getElementById(`total-${machineId}`);
        if (totalEl) totalEl.textContent = `${newTotal} bags`;

        // Update New Tab
        const totalNewEl = document.getElementById(`total-new-${machineId}`);
        if (totalNewEl) totalNewEl.textContent = `${newTotal} bags`;

        // Clear input if specified
        if (inputIdToClear) {
            const input = document.getElementById(inputIdToClear);
            if (input) input.value = '';
        }
    }

    function recordProduction(machineId, inputIdOverride = null) {
        console.log(`Recording production for machine: ${machineId}`);

        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) { alert(`⚠️ Machine ${machineId} not found`); return; }

        const inputId = inputIdOverride || `${machineId}-bags`;
        const bagsInput = document.getElementById(inputId);
        if (!bagsInput) { alert('⚠️ Unable to find the bag input. Reload page.'); return; }

        const bags = parseInt(bagsInput.value);
        if (!bags || isNaN(bags) || bags <= 0) { alert('⚠️ Please enter a valid positive number of bags'); return; }

        const machineName = getMachineDisplayName(machine);
        const rawSizeId = getMachineSizeId(machine);
        const sizeId = rawSizeId;

        if (!sizeId) { alert(`⚠️ Please set a size for ${machineName} in Size Control first`); return; }
        const sizeLabel = App.utils.resolveSizeName(sizeId);

        const stage = getMachineStage(machine);
        const sizeKey = sizeId; // Use standard key for consistency
        const prevStage = InventoryEngine.STAGE_ORDER[stage]?.prev;

        // Validation: auto-deduct from previous stage
        let deductFromPrev = false;
        const wireCheck = stage === 'Header' ? ensureHeaderWireAvailable(machine, bags) : null;
        if (wireCheck && !wireCheck.ok) return;
        if (prevStage && prevStage !== 'Wire Input') {
            const prevInv = (App.state.inventory && App.state.inventory[prevStage]) || {};
            const available = prevInv[sizeKey] || 0;
            if (available < bags) {
                alert(`⚠️ Insufficient inventory in ${prevStage}\nRequired: ${bags} bags\nAvailable: ${available} bags`);
                return;
            }
            deductFromPrev = true;
        }

        // New Entry ID
        const entryId = `prod-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

        // Construct Atomic Payload
        const atomicUpdates = {};

        // 1. Production Entry
        atomicUpdates[`productionEntries/${entryId}`] = {
            id: entryId,
            machineId: machineId,
            machineName: machineName,
            size: sizeId,
            bags: bags,
            timestamp: new Date().toISOString(),
            stage: stage
        };

        // 2. Machine Stats (Atomic Increment)
        // Use ServerValue.increment so we don't overwrite with stale local data
        atomicUpdates[`machines/${machineId}/dailyProduction`] = firebase.database.ServerValue.increment(bags);
        atomicUpdates[`machines/${machineId}/clickerCount`] = firebase.database.ServerValue.increment(bags);

        // 3. Inventory Updates (Root Path - Atomic Increment)
        // Add to Current Stage
        atomicUpdates[`inventory/${stage}/${sizeKey}`] = firebase.database.ServerValue.increment(bags);

        // Deduct from Previous Stage
        if (deductFromPrev) {
            // Decrement by adding negative
            atomicUpdates[`inventory/${prevStage}/${sizeKey}`] = firebase.database.ServerValue.increment(-bags);
        }
        // Deduct Raw Wire for Header (treat wire as prerequisite)
        if (wireCheck && wireCheck.ok && wireCheck.wireSizeId) {
            atomicUpdates[`inventory/Wire/${wireCheck.wireSizeId}`] = firebase.database.ServerValue.increment(-bags);
        }

        // Optimistic UI data
        const currentDailyTotal = (machine.dailyProduction || 0);

        // Execute Atomic Write
        database.ref().update(atomicUpdates)
            .then(() => {
                console.log('Production recorded atomically');
                // Optimistic UI Update for BOTH tabs
                updateMachineUI(machineId, currentDailyTotal + bags, inputId);

                // Alert / Toast
                const dedMsg = deductFromPrev ? ` (deducted from ${prevStage})` : '';
                App.ui.showToast(`Recorded ${bags} bags of ${sizeLabel} from ${machineName}${dedMsg}`, 'success');

                // Logs handled by listeners or fire-and-forget here
                recordActionLog('Production Entry', `${machineName} recorded ${bags} bags`, {
                    machineId, size: sizeLabel, bags, stage, prevStage: deductFromPrev ? prevStage : null
                });

            })
            .catch(err => {
                console.error('Atomic Production Save Failed', err);
                alert('Shown Toast: Failed to save production.');
            });
    }

    function addOneBag(machineId) {
        // Atomic logic for +1 bag
        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) return;

        const bags = 1;
        const machineName = getMachineDisplayName(machine);
        const rawSizeId = getMachineSizeId(machine);
        const sizeId = rawSizeId;
        if (!sizeId) { alert(`Set size for ${machineName} first`); return; }

        const stage = getMachineStage(machine);
        const sizeKey = sizeId;

        // ---- NEW: Smart Fallback (Waterfall) Priority Map ----
        const SOURCE_PRIORITY = {
            'Plating': ['Tampering', 'Furnace', 'Rolling'],
            'Tampering': ['Furnace', 'Rolling'],
            'Furnace': ['Rolling'],
            'Rolling': ['SDS', 'Header'],
            'SDS': ['Header'],
            'Header': ['Wire'] // Special case handled by ensureHeaderWireAvailable
        };

        const priorities = SOURCE_PRIORITY[stage] || [];
        let deductFromStage = null;
        let warningMessage = '';
        let usedKey = null;

        // 1. Header Special Check (Wire)
        if (stage === 'Header') {
            const wireCheck = ensureHeaderWireAvailable(machine, bags);
            if (!wireCheck || !wireCheck.ok) return;
            deductFromStage = 'Wire';
        } else {
            // 2. Waterfall Search for everything else
            let foundSource = false;

            for (const candidateStage of priorities) {
                const inv = (App.state.inventory && App.state.inventory[candidateStage]) || {};

                // Brute Force Search
                const matchKey = findMatchingInventoryKey(inv, sizeId);

                if (matchKey) {
                    const item = inv[matchKey];
                    const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;

                    if (qty >= bags) {
                        deductFromStage = candidateStage;
                        foundSource = true;
                        usedKey = matchKey;
                        if (candidateStage !== priorities[0]) {
                            warningMessage = ` (from ${candidateStage})`;
                        }
                        break;
                    }
                }
            }

            if (!foundSource) {
                alert(`⚠️ Insufficient Inventory!\nRequired: 1 bag of ${App.utils.resolveSizeName(sizeId)}\n\nChecked in:\n${priorities.map(p => {
                    const inv = App.state.inventory?.[p] || {};
                    const keys = Object.keys(inv).join(', ');
                    return `- ${p}: [Keys: ${keys.substring(0, 50)}...]`;
                }).join('\n')}`);
                return;
            }
        }

        const entryId = `prod-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
        const atomicUpdates = {};

        // 1. Log Entry
        atomicUpdates[`productionEntries/${entryId}`] = {
            id: entryId, machineId, machineName, size: sizeId, bags, timestamp: new Date().toISOString(), stage,
            remarks: warningMessage ? warningMessage.trim() : null
        };

        // 2. Machine Stats (Atomic Increment)
        atomicUpdates[`machines/${machineId}/dailyProduction`] = firebase.database.ServerValue.increment(bags);
        atomicUpdates[`machines/${machineId}/clickerCount`] = firebase.database.ServerValue.increment(bags);

        // 3. Inventory Updates (Atomic Increment)
        // Option 1 inventory shape: inventory/<stage>/<sizeId> is ALWAYS numeric
        atomicUpdates[`inventory/${stage}/${sizeKey}`] = firebase.database.ServerValue.increment(bags);

        // Deduct logic
        if (stage === 'Header') {
            const wireSizeId = machine.wire_size_id || machine.wireSizeId;
            if (wireSizeId) {
                // Option 1 inventory shape: inventory/Wire/<wireSizeId> is numeric
                atomicUpdates[`inventory/Wire/${wireSizeId}`] = firebase.database.ServerValue.increment(-bags);
            }
        } else if (deductFromStage) {
            atomicUpdates[`inventory/${deductFromStage}/${usedKey || sizeKey}`] = firebase.database.ServerValue.increment(-bags);
        }

        // Optimistic UI calculation (just for display)
        const currentDailyTotal = (machine.dailyProduction || 0);

        database.ref().update(atomicUpdates)
            .then(() => {
                // Optimistic UI Update for BOTH tabs
                updateMachineUI(machineId, currentDailyTotal + bags);
                App.ui.showToast(`+1 Bag Recorded for ${machineName}${warningMessage}`, 'success');
            })
            .catch(err => {
                console.error('Add Bag Failed', err);
                alert('Shown Toast: Failed to save production.');
            });

        // Log action (fire-and-forget)
        const sizeLabel = App.utils.resolveSizeName(sizeId);
        recordActionLog('Production Entry', `${machineName} +1 bag recorded`, {
            machineId, size: sizeLabel, bags: 1, stage, source: deductFromStage, reason: '+1 button'
        });
    }

    function resetClicker(machineId) {
        if (!confirm('Reset daily total?')) return;

        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) return;

        const atomicUpdates = {};

        // Reset Machine Stats (Root Path)
        atomicUpdates[`machines/${machineId}/dailyProduction`] = 0;
        atomicUpdates[`machines/${machineId}/clickerCount`] = 0;

        database.ref().update(atomicUpdates)
            .then(() => {
                // Optimistic UI Update for BOTH tabs
                updateMachineUI(machineId, 0);
                App.ui.showToast(`Counter reset for ${getMachineDisplayName(machine)}`, 'success');
            })
            .catch(err => alert('Failed to reset counter'));

        // Log action (fire-and-forget)
        recordActionLog('Production Reset', `${getMachineDisplayName(machine)} counter reset`, {
            machineId,
            previousTotal: machine.dailyProduction
        });
    }

    // Expose functions globally
    window.renderProductionEntryTab = renderProductionEntryTab;
    window.recordProduction = recordProduction;
    window.addOneBag = addOneBag;
    window.resetClicker = resetClicker;

    // ==========================================
    // NEW PRODUCTION TAB LOGIC (DUPLICATE)
    // ==========================================

    let productionNewFilter = localStorage.getItem('productionNewFilter') || 'All';

    window.renderProductionNewTab = function () {
        const container = document.getElementById('production-new-grid');
        if (!container) return;
        container.innerHTML = '';
        container.className = ''; // Remove grid class

        // Safe init
        if (!App.state.machines) App.state.machines = [];
        if (!App.state.machineDailyTotals) App.state.machineDailyTotals = {};

        const machineGroups = [
            { name: 'Header Machines', type: 'Header' },
            { name: 'SDS Machines', type: 'SDS' },
            { name: 'Rolling Machines', type: 'Rolling' },
            { name: 'Hardening Furnace', type: 'Furnace' },
            { name: 'Tampering Machine', type: 'Tampering' },
            { name: 'Plating Machines', type: 'Plating' }
        ];

        const roleAllowedTypes = getCurrentRoleMachineTypes(); // null => no restriction
        let renderedAnyGroup = false;

        machineGroups.forEach(group => {
            // New Filter logic
            if (productionNewFilter !== 'All' && group.type !== productionNewFilter) return;

            // Role-based filter
            if (roleAllowedTypes && !roleAllowedTypes.includes(group.type)) return;

            const groupMachines = App.state.machines.filter(m => {
                return (m.machine_type || m.type) === group.type;
            });
            if (groupMachines.length === 0) return;

            renderedAnyGroup = true;

            const sectionDiv = document.createElement('div');
            sectionDiv.className = 'machine-group-section production-new';
            sectionDiv.style = 'margin-bottom: var(--space-24);';

            sectionDiv.innerHTML = `
                <div class="machine-group-header" style="display: flex; align-items: center; gap: var(--space-12); margin-bottom: var(--space-16); cursor: pointer;" onclick="toggleProductionNewGroup('${group.type}')">
                    <span class="group-toggle-icon" id="prod-new-toggle-${group.type}" style="font-size: var(--font-size-lg); transition: transform var(--duration-normal);">▼</span>
                    <h3 style="margin: 0; color: var(--color-primary);">${group.name} (${groupMachines.length})</h3>
                </div>
                <div class="machine-group-content" id="prod-new-content-${group.type}" style="display: block;">
                    <div class="machine-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-16);">
                        ${groupMachines.map(machine => `
                            <div class="machine-card">
                                <div class="machine-header">
                                    <span class="machine-name">${getMachineDisplayName(machine)}</span>
                                    <span class="status ${(machine.status || 'Idle').toLowerCase()}">${machine.status || 'Idle'}</span>
                                </div>
                                
                                <div style="margin-bottom: var(--space-12); font-size: var(--font-size-sm); color: var(--color-text-secondary);">
                                    Current Size: <strong id="current-size-new-${machine.id}" style="font-size: 1.3em;">${App.utils.resolveSizeName(getMachineSizeId(machine))}</strong><br>
                                    Today's Total: <strong id="total-new-${machine.id}" style="color: var(--color-primary); font-size: calc(var(--font-size-lg) * 1.69);">${machine.dailyProduction || 0} bags</strong>
                                </div>
                                
                                <div class="production-input">
                                    <div style="flex: 1;">
                                        <label class="form-label" style="font-size: 1.3em;">Bags Since Last Reading:</label>
                                        <input type="number" class="form-control" id="${machine.id}-bags-new" 
                                               placeholder="Enter bag count" min="0">
                                    </div>
                                    <button class="prod-action-btn" style="font-size: 1.3em;" onclick="recordProduction('${machine.id}', '${machine.id}-bags-new')">Enter</button>
                                    <button class="prod-action-btn secondary" style="font-size: 1.3em;" onclick="resetClicker('${machine.id}')">Reset</button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;

            container.appendChild(sectionDiv);
        });

        if (!renderedAnyGroup) {
            container.innerHTML = '<p style="color:#ccc;">No machines available for your role / filters.</p>';
        }

        // Update Date Display
        const dateEl = document.getElementById('production-new-date');
        if (dateEl) dateEl.textContent = new Date().toLocaleDateString();

        // Update Filter Select
        const select = document.getElementById('productionNewFilterSelect');
        if (select) select.value = productionNewFilter;
    };

    // ==========================================
    // RECORD PRODUCTION (FLEXIBLE ROUTING)
    // ==========================================
    window.recordProduction = function (machineId, inputIdOverride = null) {
        console.log(`Recording production for machine: ${machineId}`);

        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) { alert(`⚠️ Machine ${machineId} not found`); return; }

        const inputId = inputIdOverride || `${machineId}-bags`;
        const bagsInput = document.getElementById(inputId);
        if (!bagsInput) { alert('⚠️ Unable to find the bag input. Reload page.'); return; }

        const bags = parseInt(bagsInput.value);
        if (!bags || isNaN(bags) || bags <= 0) { alert('⚠️ Please enter a valid positive number of bags'); return; }

        const machineName = getMachineDisplayName(machine);
        const rawSizeId = getMachineSizeId(machine);
        const sizeId = rawSizeId;

        if (!sizeId) { alert(`⚠️ Please set a size for ${machineName} in Size Control first`); return; }
        const sizeLabel = App.utils.resolveSizeName(sizeId);

        const stage = getMachineStage(machine);
        const sizeKey = sizeId;

        // ---- NEW: Smart Fallback (Waterfall) Priority Map ----
        const SOURCE_PRIORITY = {
            'Plating': ['Tampering', 'Furnace', 'Rolling'],
            'Tampering': ['Furnace', 'Rolling'],
            'Furnace': ['Rolling'],
            'Rolling': ['SDS', 'Header'],
            'SDS': ['Header'],
            'Header': ['Wire'] // Special case handled by ensureHeaderWireAvailable
        };

        const priorities = SOURCE_PRIORITY[stage] || [];

        let deductFromStage = null;
        let warningMessage = '';
        let usedKey = null;

        // 1. Header Special Check (Wire)
        if (stage === 'Header') {
            const wireCheck = ensureHeaderWireAvailable(machine, bags); // 1:1 Logic
            if (!wireCheck || !wireCheck.ok) return;
            deductFromStage = 'Wire';
            // Note: actual atomic wire deduction happens below based on wireCheck.wireSizeId
        } else {
            // 2. Waterfall Search for everything else
            let foundSource = false;

            for (const candidateStage of priorities) {
                const inv = (App.state.inventory && App.state.inventory[candidateStage]) || {};

                // Brute Force Search
                const matchKey = findMatchingInventoryKey(inv, sizeId);

                if (matchKey) {
                    const item = inv[matchKey];
                    const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;

                    if (qty >= bags) {
                        deductFromStage = candidateStage;
                        foundSource = true;
                        usedKey = matchKey;
                        if (candidateStage !== priorities[0]) {
                            warningMessage = ` (Stock from ${candidateStage})`;
                        }
                        break;
                    }
                }
            }

            if (!foundSource) {
                alert(`⚠️ Insufficient Inventory!\nRequired: ${bags} bags of ${sizeLabel}\n\nChecked in:\n${priorities.map(p => {
                    const inv = App.state.inventory?.[p] || {};
                    // Debug info: show all keys in stage to help diagnosing
                    const keys = Object.keys(inv).join(', ');
                    return `- ${p}: [Keys: ${keys.substring(0, 50)}...]`;
                }).join('\n')}\n\nSystem could not match "${sizeLabel}" or "${sizeId}"`);
                return;
            }
        }

        // New Entry ID
        const entryId = `prod-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

        // Construct Atomic Payload
        const atomicUpdates = {};

        // 1. Production Entry
        atomicUpdates[`productionEntries/${entryId}`] = {
            id: entryId,
            machineId: machineId,
            machineName: machineName,
            size: sizeId,
            bags: bags,
            timestamp: new Date().toISOString(),
            stage: stage,
            remarks: warningMessage ? warningMessage.trim() : null
        };

        // 2. Machine Stats (Atomic Increment)
        atomicUpdates[`machines/${machineId}/dailyProduction`] = firebase.database.ServerValue.increment(bags);
        atomicUpdates[`machines/${machineId}/clickerCount`] = firebase.database.ServerValue.increment(bags);

        // 3. Inventory Updates (Add to Current Stage)
        // Use ID for new entries to promote cleanliness, unless we are deducting from Name? 
        // No, output should always try to use ID if possible.
        // Actually, let's keep it simple: always write to sizeKey (ID).
        // Option 1 inventory shape: inventory/<stage>/<sizeId> is ALWAYS numeric
        atomicUpdates[`inventory/${stage}/${sizeKey}`] = firebase.database.ServerValue.increment(bags);

        // 4. Inventory Deductions
        if (stage === 'Header') {
            // Deduct Wire (Using 1:1 logic as confirmed)
            const wireSizeId = machine.wire_size_id || machine.wireSizeId;
            if (wireSizeId) {
                // Option 1 inventory shape: inventory/Wire/<wireSizeId> is numeric
                atomicUpdates[`inventory/Wire/${wireSizeId}`] = firebase.database.ServerValue.increment(-bags);
            }
        } else if (deductFromStage) {
            // Deduct from the found source stage using the key we found it under (ID or Name)
            // This is CRITICAL: if we found stock under Name, we must deduct from Name.
            const deductionKey = usedKey || sizeKey;
            atomicUpdates[`inventory/${deductFromStage}/${deductionKey}`] = firebase.database.ServerValue.increment(-bags);
        }

        // Execute Atomic Write
        database.ref().update(atomicUpdates)
            .then(() => {
                console.log('Production recorded atomically');
                const currentDailyTotal = (machine.dailyProduction || 0);
                // Optimistic UI Update for BOTH tabs
                updateMachineUI(machineId, currentDailyTotal + bags, inputId);

                // Alert / Toast
                App.ui.showToast(`Recorded ${bags} bags${warningMessage}`, 'success');

                // Logs
                recordActionLog('Production Entry', `${machineName} recorded ${bags} bags`, {
                    machineId, size: sizeLabel, bags, stage, source: deductFromStage
                });
            })
            .catch(err => {
                console.error('Atomic Production Save Failed', err);
                alert('Shown Toast: Failed to save production.');
            });
    };
    window.toggleProductionNewGroup = function (groupType) {
        const content = document.getElementById(`prod-new-content-${groupType}`);
        const icon = document.getElementById(`prod-new-toggle-${groupType}`);
        if (!content || !icon) return;

        if (content.style.display === 'none') {
            content.style.display = 'block';
            icon.textContent = '▼';
            icon.style.transform = 'rotate(0deg)';
        } else {
            content.style.display = 'none';
            icon.textContent = '▶';
            icon.style.transform = 'rotate(-90deg)';
        }
    };

    window.setProductionNewFilter = function (type) {
        productionNewFilter = type;
        try { localStorage.setItem('productionNewFilter', type); } catch (e) { }
        renderProductionNewTab();
    };

})();
