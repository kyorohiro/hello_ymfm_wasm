function clampValue(value, min, max) {
  return Math.min(
    max,
    Math.max(min, value)
  );
}

/**
 * Convert a display operator number (1..4) to the synth API's
 * logical operator number (0..3).
 */
export function displayOperatorToApiOperator(
  operator
) {
  return operator - 1;
}

/**
 * Convert the synth API's logical operator number (0..3) to a
 * display operator number (1..4).
 */
export function apiOperatorToDisplayOperator(
  operator
) {
  return operator + 1;
}

export function createParamControl(config) {
  const {
    label,
    min: initialMin,
    max: initialMax,
    step,
    value,
    onChange,
    showLabel = true,
    booleanMode = false,
    category = "",
    wheelAdjust = true,
    dragPixelsPerStep,
    dragSensitivity = 1,
    directEntry = false,
    coarseDragSteps = 1,
    formatValue = String,
  } = config;
  let min=initialMin,max=initialMax;

  const wrapper =
    document.createElement("div");
  wrapper.className = "param-control";
  if (category) {
    wrapper.classList.add(
      `param-category-${category}`
    );
  }
  if (!showLabel) {
    wrapper.classList.add("no-label");
  }
  if (booleanMode) {
    wrapper.classList.add("is-boolean");
  }

  const labelElement =
    document.createElement("div");
  labelElement.className = "param-label";
  labelElement.textContent = label;

  const minusButton =
    document.createElement("button");
  minusButton.type = "button";
  minusButton.className = "param-button";
  minusButton.textContent = "-";

  const valueElement =
    document.createElement("button");
  valueElement.type = "button";
  valueElement.className = "param-value";
  valueElement.setAttribute(
    "aria-label",
    label
  );

  const plusButton =
    document.createElement("button");
  plusButton.type = "button";
  plusButton.className = "param-button";
  plusButton.textContent = "+";

  let currentValue = value;

  const updateVisual =
    (nextValue) => {
      // Preset / channel / synth updates also change the basis for edits.
      currentValue = nextValue;
      if (booleanMode) {
        const text=nextValue ? "ON" : "OFF";
        if(valueElement.textContent!==text)valueElement.textContent=text;
        valueElement.classList.toggle(
          "is-on",
          Boolean(nextValue)
        );
        return;
      }
      const text=formatValue(nextValue);
      if(valueElement.textContent!==text)valueElement.textContent=text;
    };

  let dragStartX = 0;
  let dragStartValue = value;
  let dragPointer=null, dragged=false, dragMultiplier=1;
  const dragPixelsForFullRange = 160;

  function cancelDrag() {
    const pointer=dragPointer;dragPointer=null;
    if(pointer!==null&&valueElement.hasPointerCapture(pointer))valueElement.releasePointerCapture(pointer);
    valueElement.classList.remove('is-dragging');
  }
  // Sample-backed controls can change their legal interval after loading a
  // preset or moving its other endpoint. Updating bounds is not a user edit.
  function updateRange(nextMin,nextMax) {
    if(!Number.isFinite(nextMin)||!Number.isFinite(nextMax)||nextMin>nextMax)throw new RangeError('Invalid parameter range');
    if(nextMin===min&&nextMax===max)return;
    cancelDrag();min=nextMin;max=nextMax;
    if(typeof currentValue==='number'&&Number.isFinite(currentValue))updateVisual(clampValue(currentValue,min,max));
  }

  const applyValue =
    (nextValue) => {
      currentValue = booleanMode
        ? Boolean(nextValue)
        : clampValue(
            nextValue,
            min,
            max
          );
      updateVisual(currentValue);
      onChange(currentValue);
    };

  if (!booleanMode) {
    minusButton.addEventListener(
      "click",
      () => {
        applyValue(currentValue - step);
      }
    );

    plusButton.addEventListener(
      "click",
      () => {
        applyValue(currentValue + step);
      }
    );
  }

  valueElement.addEventListener(
    "pointerdown",
    (event) => {
      if (booleanMode) {
        applyValue(!currentValue);
        return;
      }
      dragged=false;
      dragMultiplier=event.shiftKey?coarseDragSteps:1;
      dragStartX = event.clientX;
      dragStartValue = currentValue;
      dragPointer=event.pointerId;
      valueElement.classList.add(
        "is-dragging"
      );
      valueElement.setPointerCapture(
        event.pointerId
      );
    }
  );

  valueElement.addEventListener(
    "pointermove",
    (event) => {
      if (booleanMode) {
        return;
      }
      if (
        valueElement.hasPointerCapture(
          event.pointerId
        ) === false
      ) {
        return;
      }

      const deltaX =
        event.clientX - dragStartX;
      const pixelsPerStep = dragPixelsPerStep ??
        (dragPixelsForFullRange * step / Math.max(step, max - min));
      const deltaSteps = Math.round(deltaX * dragSensitivity / pixelsPerStep);

      if(directEntry){
        if(deltaSteps!==0)dragged=true;
        if(!dragged)return;
      }
      applyValue(
        dragStartValue +
        deltaSteps * step * dragMultiplier
      );
    }
  );

  const endDrag =
    (event) => {
      if(dragPointer===event.pointerId)dragPointer=null;
      if (
        valueElement.hasPointerCapture(
          event.pointerId
        )
      ) {
        valueElement.releasePointerCapture(
          event.pointerId
        );
      }
      valueElement.classList.remove(
        "is-dragging"
      );
    };

  valueElement.addEventListener(
    "pointerup",
    endDrag
  );
  valueElement.addEventListener(
    "pointercancel",
    endDrag
  );
  valueElement.addEventListener('lostpointercapture',event=>{
    if(dragPointer===event.pointerId)dragPointer=null;
    valueElement.classList.remove('is-dragging');
  });

  if (directEntry && !booleanMode) {
    valueElement.title = (directEntry==='doubleClick'?'Double-click':'Click')+' to enter a value or drag to adjust.' +
      (coarseDragSteps > 1 ? ' Shift-drag for steps of '+coarseDragSteps+'.' : '');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'param-entry';
    input.setAttribute('aria-label', label + ' value');
    input.spellcheck = false;
    let editing = false;
    valueElement.addEventListener('click', event => {
      if (event.detail && (dragged || (directEntry==='doubleClick' && event.detail!==2))) return;
      editing = true;
      input.value = formatValue(currentValue);
      input.setCustomValidity('');
      valueElement.replaceWith(input);
      input.focus();
      input.select();
    });
    function finish(commit, focusButton) {
      if (!editing) return;
      const text = input.value.trim();
      let next = NaN;
      if (/^-?\d+$/.test(text)) next = Number(text);
      else if (/^(?:0x)?[0-9a-f]+$/i.test(text)) next = parseInt(text, 16);
      if (commit && (!Number.isSafeInteger(next) || next < min || next > max)) {
        if (focusButton) {
          input.setCustomValidity('Enter a value from ' + min + ' to ' + max + ' (decimal or 0x hex).');
          input.reportValidity();
          return;
        }
        commit = false;
      }
      editing = false;
      input.replaceWith(valueElement);
      if (commit) applyValue(next);
      if (focusButton) valueElement.focus();
    }
    input.addEventListener('input', () => input.setCustomValidity(''));
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      finish(event.key === 'Enter', true);
    });
    input.addEventListener('blur', () => finish(true, false));
  }

  if (wheelAdjust) {
    wrapper.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        if (booleanMode) {
          applyValue(!currentValue);
          return;
        }
        const direction =
          event.deltaY < 0
            ? step
            : -step;
        applyValue(currentValue + direction);
      },
      { passive: false }
    );
  }

  if (showLabel) {
    wrapper.appendChild(labelElement);
  }
  if (!booleanMode) {
    wrapper.appendChild(minusButton);
  }
  wrapper.appendChild(valueElement);
  if (!booleanMode) {
    wrapper.appendChild(plusButton);
  }

  updateVisual(value);

  return {
    element: wrapper,
    updateVisual,
    updateRange,
    cancelDrag,
  };
}

export function buildHeader(
  root,
  defs,
  options = {}
) {
  const { onHelpToggle } = options;
  if (!root) {
    return;
  }

  root.innerHTML = "";
  root.style.display = "grid";
  root.style.gridTemplateColumns = `repeat(${defs.length}, minmax(0, 1fr))`;

  for (const config of defs) {
    const cell =
      document.createElement("div");
    cell.className =
      "operator-header-cell";
    if (config.category) {
      cell.classList.add(
        `param-label-category-${config.category}`
      );
    }
    const labelText =
      document.createElement("span");
    labelText.textContent =
      config.label;
    cell.appendChild(labelText);

    if (
      typeof onHelpToggle ===
        "function" &&
      config.help
    ) {
      cell.classList.add("param-helpable");
      cell.tabIndex = 0;
      cell.setAttribute(
        "role",
        "button"
      );
      cell.setAttribute(
        "aria-label",
        `Show help for ${config.label}`
      );
      cell.addEventListener(
        "click",
        () => {
          onHelpToggle(config);
        }
      );
      cell.addEventListener(
        "keydown",
        (event) => {
          if (
            event.key === "Enter" ||
            event.key === " "
          ) {
            event.preventDefault();
            onHelpToggle(config);
          }
        }
      );
    }

    root.appendChild(cell);
  }
}

export function buildCommonControls({
  root,
  defs,
  state,
  controlsMap,
  onChange,
  stackedLabels = false,
  referenceColumnCount = defs.length,
  gapPx = 4,
  onHelpToggle = null,
  wheelAdjust = true,
}) {
  root.innerHTML = "";
  root.style.display = "grid";
  root.style.gridTemplateColumns = `repeat(${referenceColumnCount}, minmax(0, 1fr))`;
  root.style.gap = `${gapPx}px`;
  root.style.justifyContent = "";
  root.style.width = "";

  for (let index = 0; index < defs.length; index += 1) {
    const config = defs[index];
    const control =
      createParamControl({
        ...config,
        showLabel: false,
        wheelAdjust,
        value: state[config.id],
        onChange: (nextValue) => {
          onChange(config.id, nextValue);
        },
      });

    controlsMap.set(
      config.id,
      control
    );

    if (!stackedLabels) {
      root.appendChild(
        control.element
      );
      continue;
    }

    const cell =
      document.createElement("div");
    cell.className =
      "common-control-cell";

    const label =
      document.createElement("div");
    label.className =
      "common-control-label";
    if (config.category) {
      label.classList.add(
        `param-label-category-${config.category}`
      );
    }
    const labelText =
      document.createElement("span");
    labelText.textContent =
      config.label;
    label.appendChild(labelText);

    if (
      typeof onHelpToggle ===
        "function" &&
      config.help
    ) {
      label.classList.add("param-helpable");
      label.tabIndex = 0;
      label.setAttribute(
        "role",
        "button"
      );
      label.setAttribute(
        "aria-label",
        `Show help for ${config.label}`
      );
      label.addEventListener(
        "click",
        () => {
          onHelpToggle(config);
        }
      );
      label.addEventListener(
        "keydown",
        (event) => {
          if (
            event.key === "Enter" ||
            event.key === " "
          ) {
            event.preventDefault();
            onHelpToggle(config);
          }
        }
      );
    }

    cell.appendChild(label);
    cell.appendChild(control.element);
    cell.style.gridColumn = String(index + 1);
    root.appendChild(cell);
  }
}

export function buildOperatorControls({
  root,
  operatorNumbers,
  defs,
  operatorStates,
  controlsMap,
  onChange,
  gateControls = new Map(),
  getOperatorEnabled = () => true,
  onOperatorGateChange = null,
  wheelAdjust = true,
}) {
  root.innerHTML = "";

  for (const operator of operatorNumbers) {
    const row =
      document.createElement("div");
    row.className =
      "operator-row";

    const editableGate = typeof onOperatorGateChange === 'function';
    const name = document.createElement(editableGate ? 'button' : 'div');
    name.className =
      `operator-name${editableGate ? ' operator-gate' : ''} op-color-${operator}`;
    name.textContent =
      String(operator);
    if (editableGate) {
      name.type = 'button';
      name.dataset.operatorGate = String(operator);
      name.setAttribute('aria-label', `OP${operator} Key On`);
      name.setAttribute('aria-pressed', String(getOperatorEnabled(operator)));
      name.title = `OP${operator} Key On / Off. Off releases this operator at its RR; it does not change TL or the algorithm.`;
      // Pointer edits must leave letter keys available for playing. Keyboard
      // activation still works without reaching the global record shortcut.
      name.addEventListener('pointerdown', event => event.preventDefault());
      name.addEventListener('keydown', event => {
        if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
      });
      name.addEventListener('click', () => {
        onOperatorGateChange(operator, !getOperatorEnabled(operator));
        name.blur();
      });
      gateControls.set(operator, name);
    }

    const strip =
      document.createElement("div");
    strip.className = "param-strip";
    strip.style.display = "grid";
    strip.style.gridTemplateColumns = `repeat(${defs.length}, minmax(0, 1fr))`;
    strip.style.gap = "4px";

    const rowControls =
      new Map();

    for (const config of defs) {
      const control =
        createParamControl({
          ...config,
          showLabel: false,
          wheelAdjust,
          value:
            operatorStates[operator][
              config.id
            ],
          onChange: (nextValue) => {
            onChange(
              operator,
              config.id,
              nextValue
            );
          },
        });

      control.element.dataset.operatorParameter = config.label;
      rowControls.set(
        config.id,
        control
      );

      strip.appendChild(
        control.element
      );
    }

    controlsMap.set(
      operator,
      rowControls
    );

    row.appendChild(name);
    row.appendChild(strip);
    root.appendChild(row);
  }
}
