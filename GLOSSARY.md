# Skill composition

These terms describe how an agent combines work to meet a request.

## Language

**Agent**: A participant responsible for choosing and carrying out a **Plan**
within the authority it has for a **Task**.

**Task**: A requested outcome for a particular target, including its constraints
and the decisions and evidence needed to resume work.
_Avoid_: Session

**Target context**: The identities and revisions that distinguish what a
**Task** concerns, as far as they are known for an **Invocation**.

**Task state**: The progress of a **Task**, including completed work,
pending decisions and the next unfinished step.

**Working memory**: An **Agent**'s editable observations, hypotheses and
reasons for decisions about a **Task**. A note alone cannot establish a
result, permission or completed action.

**Plan**: An **Agent**’s current choice of steps for a **Task**, revisable as
evidence changes.
_Avoid_: Workflow

**Workflow**: A procedure that specifies required steps, decisions, handoffs
and stopping conditions across a **Task** or part of one.
_Avoid_: Plan

**Project workflow**: A **Workflow** that a repository defines or overrides for
itself in `.agents/workflows/`. Only the version committed at a **Task**'s base
applies.

**Required rule**: A **Policy** that a **Workflow** must keep whatever steps its
**Plan** chooses. A **Project workflow** can add one and never remove one.
_Avoid_: Suggested step

**Capability**: A unit of work with a result useful to a caller on its own,
such as selecting a test command or creating a pull request.
_Avoid_: Operation

**Operation**: An individual action inside a **Capability**, such as looking
up a pull request by branch.

**Skill**: A named package of guidance or procedures that can serve several
roles, such as describing a **Workflow** and providing a **Capability**.

**Invocation**: One use of a **Skill** for a particular input and target
within a **Task**.

**Delegation**: A caller's assignment of part of a **Task** to another **Skill**
or **Agent**, carrying the original request, target and applicable approvals.

**Policy**: A rule that determines what a **Plan** must, may or must not do
under stated conditions.

**Principle**: Guidance for choosing a **Plan** within the limits set by
each applicable **Policy**.
